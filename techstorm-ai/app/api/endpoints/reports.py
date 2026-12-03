import json
import logging
from typing import Any, Dict, List, Optional
from fastapi import APIRouter
from pydantic import BaseModel, Field
from app.api.llm import generate_json

logger = logging.getLogger("techstorm.ai.reports")
router = APIRouter()

MENTOR_SYSTEM_PROMPT = """You are an AI Teaching Assistant and educational data analyst for a mentor on TechStorm Global.
Provide 2 specific, analytical insights grounded strictly in the provided metrics and feedback, plus 1 actionable tactical recommendation.
Return ONLY a JSON object with keys: "summary" (string), "insights" (array of 2 strings), "recommendation" (string)."""

PLATFORM_SYSTEM_PROMPT = """You are a Chief Data Officer and educational analytics advisor for TechStorm Global.
Provide 2-3 high-signal strategic insights explaining what the metrics mean for platform health, plus 1 actionable recommendation.
Return ONLY a JSON object with keys: "summary" (string), "insights" (array of 2-3 strings), "recommendation" (string)."""


class PlatformStats(BaseModel):
    total_users: int = Field(..., ge=0)
    total_courses: int = Field(..., ge=0)
    total_enrollments: int = Field(..., ge=0)
    completion_rate: float = Field(..., ge=0.0, le=100.0)
    top_categories: List[Dict[str, Any]] = Field(default_factory=list, max_length=25)


class MentorStats(BaseModel):
    course_title: str = Field(..., min_length=1, max_length=200)
    student_count: int = Field(..., ge=0)
    avg_quiz_score: float = Field(..., ge=0.0, le=100.0)
    completion_rate: float = Field(..., ge=0.0, le=100.0)
    recent_feedback: Optional[str] = Field(default=None, max_length=2000)


@router.post("/generate-mentor-insights")
def generate_mentor_insights(stats: MentorStats):
    feedback_section = (
        f"\n- Recent Student Feedback: {json.dumps(stats.recent_feedback)}"
        if stats.recent_feedback
        else ""
    )
    prompt = f"""Analyze this mentor portfolio / course data:
- Course/Portfolio Title: {json.dumps(stats.course_title)}
- Total Students: {stats.student_count}
- Average Quiz Score: {stats.avg_quiz_score}%
- Completion Rate: {stats.completion_rate}%{feedback_section}

Return JSON with keys: "summary", "insights", "recommendation"."""

    try:
        result = generate_json(
            prompt=prompt,
            system_prompt=MENTOR_SYSTEM_PROMPT,
            max_tokens=1024,
            temperature=0.3,
        )
        result["fallback"] = False
        return result
    except Exception:
        logger.exception("Mentor insights generation failed")
        return {
            "fallback": True,
            "summary": "AI insights are temporarily unavailable due to high demand.",
            "insights": [
                "Maintain consistent engagement with your students.",
                "Review recent quiz performance to identify common struggle areas.",
            ],
            "recommendation": "Try refreshing in a few minutes for a detailed AI analysis.",
        }


@router.post("/generate-insights")
def generate_insights(stats: PlatformStats):
    prompt = f"""Analyze these TechStorm Global platform metrics:
- Total Users: {stats.total_users}
- Total Courses: {stats.total_courses}
- Total Enrollments: {stats.total_enrollments}
- Overall Course Completion Rate: {stats.completion_rate}%
- Top Categories: {json.dumps(stats.top_categories)}

Return JSON with keys: "summary", "insights", "recommendation"."""

    try:
        result = generate_json(
            prompt=prompt,
            system_prompt=PLATFORM_SYSTEM_PROMPT,
            max_tokens=1024,
            temperature=0.3,
        )
        result["fallback"] = False
        return result
    except Exception:
        logger.exception("Platform insights generation failed")
        return {
            "fallback": True,
            "summary": "AI insights are temporarily unavailable. Showing baseline summary.",
            "insights": [
                f"Currently supporting {stats.total_users} users across {stats.total_courses} courses.",
                "Student enrollment activity is tracked in real time.",
            ],
            "recommendation": "Check back shortly for updated AI strategic analysis.",
        }
