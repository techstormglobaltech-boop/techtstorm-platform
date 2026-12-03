import hashlib
import json
import logging
import os
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from dotenv import load_dotenv
from huggingface_hub import InferenceClient
from openai import OpenAI

load_dotenv()

logger = logging.getLogger("techstorm.ai.llm")

_MODEL_CACHE_TTL_SECONDS = 3600
_MAX_MODELS_PER_PROVIDER = 5
_LLM_TIMEOUT_SECONDS = float(os.getenv("LLM_TIMEOUT_SECONDS", "45"))
_MODEL_CACHE: Dict[str, Tuple[float, List[str]]] = {}
_MODEL_CACHE_LOCK = threading.Lock()


def _strip_reasoning_tags(content: str) -> str:
    text = content.strip()
    if "<think>" in text and "</think>" in text:
        text = text.split("</think>", 1)[1].strip()
    return text


def extract_json(content: str) -> Dict[str, Any]:
    """Safely extract and parse a JSON object from LLM text output."""
    text = _strip_reasoning_tags(content)
    if "```json" in text:
        text = text.split("```json", 1)[1].split("```", 1)[0].strip()
    elif "```" in text:
        text = text.split("```", 1)[1].split("```", 1)[0].strip()

    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            parsed = json.loads(text[start : end + 1])
        else:
            raise

    if not isinstance(parsed, dict):
        raise ValueError("Expected top-level JSON object from LLM.")
    return parsed


def _detect_provider_config(raw_key: str) -> Tuple[str, List[str]]:
    """Detect the OpenAI-compatible base_url and default candidate models from key prefix."""
    key = raw_key.strip()
    if key.startswith("xai-"):
        return "https://api.x.ai/v1", ["grok-3-mini", "grok-3", "grok-2-latest"]
    if key.startswith("AIza"):
        return "https://generativelanguage.googleapis.com/v1beta/openai/", [
            "gemini-2.5-flash",
            "gemini-2.0-flash",
        ]
    if key.startswith("sk-or-"):
        return "https://openrouter.ai/api/v1", [
            "meta-llama/llama-3.3-70b-instruct:free",
            "google/gemini-2.0-flash-exp:free",
        ]
    if key.startswith("sk-") and not key.startswith("gsk_"):
        return "https://api.openai.com/v1", ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"]
    return "https://api.groq.com/openai/v1", [
        "meta-llama/llama-4-scout-17b-16e-instruct",
        "meta-llama/llama-4-maverick-17b-128e-instruct",
        "llama-3.3-70b-versatile",
        "qwen/qwen3-32b",
        "llama-3.1-8b-instant",
    ]


def get_available_models_for_client(
    client: OpenAI,
    cache_key: str,
    fallback_candidates: List[str],
) -> List[str]:
    """Query /models with a bounded, thread-safe TTL cache to pick active chat models."""
    now = time.monotonic()
    with _MODEL_CACHE_LOCK:
        cached = _MODEL_CACHE.get(cache_key)
        if cached and (now - cached[0]) < _MODEL_CACHE_TTL_SECONDS:
            return cached[1]

    try:
        models_resp = client.models.list()
        all_ids = [m.id for m in models_resp.data]
        skip_keywords = (
            "whisper",
            "tts",
            "guard",
            "embed",
            "moderation",
            "orpheus",
            "playai",
            "distil-whisper",
            "allam",
        )
        chat_ids = [
            mid for mid in all_ids if not any(kw in mid.lower() for kw in skip_keywords)
        ]

        ordered = [m for m in fallback_candidates if m in chat_ids]
        for mid in chat_ids:
            if mid not in ordered:
                ordered.append(mid)

        selected = ordered[:_MAX_MODELS_PER_PROVIDER]
        if selected:
            with _MODEL_CACHE_LOCK:
                _MODEL_CACHE[cache_key] = (now, selected)
            return selected
    except Exception as exc:
        logger.warning("Dynamic model listing failed: %s", exc)

    return fallback_candidates[:_MAX_MODELS_PER_PROVIDER]


def _build_messages(
    prompt: str,
    system_prompt: Optional[str],
    json_mode: bool,
) -> List[Dict[str, str]]:
    messages: List[Dict[str, str]] = []
    sys_parts: List[str] = []
    if system_prompt:
        sys_parts.append(system_prompt.strip())
    if json_mode:
        sys_parts.append(
            "Output strictly a single valid raw JSON object with no markdown fences or extra prose."
        )
    if sys_parts:
        messages.append({"role": "system", "content": "\n\n".join(sys_parts)})

    user_content = prompt.strip()
    if json_mode and "json" not in user_content.lower():
        user_content += "\n\nRespond strictly with a valid JSON object."
    messages.append({"role": "user", "content": user_content})
    return messages


def _call_openai_compat(
    client: OpenAI,
    model_name: str,
    messages: List[Dict[str, str]],
    max_tokens: int,
    temperature: float,
    json_mode: bool,
) -> Optional[str]:
    kwargs: Dict[str, Any] = {
        "model": model_name,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}
    try:
        resp = client.chat.completions.create(**kwargs)
    except Exception as inner_exc:
        err_text = str(inner_exc)
        if json_mode and (
            "response_format" in err_text
            or "json_validate_failed" in err_text
            or "400" in err_text
        ):
            kwargs.pop("response_format", None)
            resp = client.chat.completions.create(**kwargs)
        else:
            raise
    content = resp.choices[0].message.content
    return _strip_reasoning_tags(content) if content else None


def _run_cascade(
    prompt: str,
    *,
    system_prompt: Optional[str] = None,
    max_tokens: int = 2048,
    temperature: float = 0.3,
    json_mode: bool = False,
    validator: Optional[Callable[[str], Any]] = None,
) -> Any:
    errors: List[str] = []
    messages = _build_messages(prompt, system_prompt, json_mode)

    def _try_result(provider_label: str, model_name: str, raw_content: Optional[str]):
        if not raw_content:
            raise ValueError("Empty response content")
        if validator is not None:
            return validator(raw_content)
        return raw_content

    # 1. Primary (Groq / auto-detected OpenAI-compatible provider)
    groq_key = (os.getenv("GROQ_API_KEY") or "").strip()
    if groq_key:
        base_url, default_candidates = _detect_provider_config(groq_key)
        key_hash = hashlib.sha256(groq_key.encode("utf-8")).hexdigest()[:12]
        cache_key = f"{base_url}:{key_hash}"
        groq_client = OpenAI(
            api_key=groq_key,
            base_url=base_url,
            timeout=_LLM_TIMEOUT_SECONDS,
            max_retries=0,
        )
        models_to_try = get_available_models_for_client(
            groq_client, cache_key, default_candidates
        )
        for model_name in models_to_try:
            try:
                content = _call_openai_compat(
                    groq_client, model_name, messages, max_tokens, temperature, json_mode
                )
                result = _try_result("Primary", model_name, content)
                logger.info("LLM success via Primary (%s)", model_name)
                return result
            except Exception as exc:
                err_str = str(exc)
                logger.warning("Primary (%s) failed: %s", model_name, err_str[:200])
                errors.append(f"Primary({model_name})")
                if "401" in err_str or "403" in err_str:
                    break
                if "429" in err_str:
                    time.sleep(0.5)

    # 2. Google Gemini (OpenAI-compatible endpoint)
    gemini_key = (
        os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or ""
    ).strip()
    if gemini_key:
        gemini_client = OpenAI(
            api_key=gemini_key,
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            timeout=_LLM_TIMEOUT_SECONDS,
            max_retries=0,
        )
        for model_name in ("gemini-2.5-flash", "gemini-2.0-flash"):
            try:
                content = _call_openai_compat(
                    gemini_client, model_name, messages, max_tokens, temperature, json_mode
                )
                result = _try_result("Gemini", model_name, content)
                logger.info("LLM success via Gemini (%s)", model_name)
                return result
            except Exception as exc:
                err_str = str(exc)
                logger.warning("Gemini (%s) failed: %s", model_name, err_str[:200])
                errors.append(f"Gemini({model_name})")
                if "401" in err_str or "403" in err_str:
                    break

    # 3. OpenAI
    openai_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if openai_key:
        openai_client = OpenAI(
            api_key=openai_key,
            timeout=_LLM_TIMEOUT_SECONDS,
            max_retries=0,
        )
        for model_name in ("gpt-4o-mini", "gpt-4.1-mini"):
            try:
                content = _call_openai_compat(
                    openai_client, model_name, messages, max_tokens, temperature, json_mode
                )
                result = _try_result("OpenAI", model_name, content)
                logger.info("LLM success via OpenAI (%s)", model_name)
                return result
            except Exception as exc:
                err_str = str(exc)
                logger.warning("OpenAI (%s) failed: %s", model_name, err_str[:200])
                errors.append(f"OpenAI({model_name})")
                if "401" in err_str or "403" in err_str:
                    break

    # 4. Hugging Face Inference Router
    hf_token = (
        os.getenv("HF_TOKEN") or os.getenv("HUGGINGFACE_API_KEY") or ""
    ).strip()
    if hf_token:
        hf_client = InferenceClient(token=hf_token, timeout=_LLM_TIMEOUT_SECONDS)
        for model_name in (
            "meta-llama/Llama-3.3-70B-Instruct",
            "Qwen/Qwen2.5-72B-Instruct",
            "meta-llama/Llama-3.1-8B-Instruct",
        ):
            try:
                resp = hf_client.chat_completion(
                    messages,
                    model=model_name,
                    max_tokens=max_tokens,
                    temperature=temperature,
                )
                raw = resp.choices[0].message.content
                content = _strip_reasoning_tags(raw) if raw else None
                result = _try_result("HF", model_name, content)
                logger.info("LLM success via HF (%s)", model_name)
                return result
            except Exception as exc:
                err_str = str(exc)
                logger.warning("HF (%s) failed: %s", model_name, err_str[:200])
                errors.append(f"HF({model_name})")
                if "402" in err_str or "401" in err_str:
                    break
                if "429" in err_str:
                    time.sleep(0.5)

    summary = ", ".join(errors) if errors else "no AI providers configured"
    raise RuntimeError(f"All AI providers failed ({summary})")


def generate_text(
    prompt: str,
    max_tokens: int = 2048,
    temperature: float = 0.3,
    json_mode: bool = False,
    system_prompt: Optional[str] = None,
) -> str:
    return _run_cascade(
        prompt,
        system_prompt=system_prompt,
        max_tokens=max_tokens,
        temperature=temperature,
        json_mode=json_mode,
    )


def generate_json(
    prompt: str,
    max_tokens: int = 2048,
    temperature: float = 0.3,
    system_prompt: Optional[str] = None,
) -> Dict[str, Any]:
    return _run_cascade(
        prompt,
        system_prompt=system_prompt,
        max_tokens=max_tokens,
        temperature=temperature,
        json_mode=True,
        validator=extract_json,
    )
