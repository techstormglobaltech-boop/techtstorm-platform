import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ml_dsa65 } = require('@noble/post-quantum/ml-dsa.js');

export interface HybridSignatureResult {
  algorithm: string;
  keyId: string;
  mlDsaSignature: string;
  ed25519Signature: string;
}

export interface HybridVerificationResult {
  valid: boolean;
  mlDsa65Valid: boolean;
  ed25519Valid: boolean;
  algorithm: string;
  keyId: string;
}

// ASN.1 DER prefix for wrapping a raw 32-byte Ed25519 private seed into PKCS#8
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

@Injectable()
export class PqcCryptoService {
  private readonly logger = new Logger(PqcCryptoService.name);
  private readonly mlDsaPublicKey: Uint8Array;
  private readonly mlDsaSecretKey: Uint8Array;
  private readonly ed25519PrivateKey: crypto.KeyObject;
  private readonly ed25519PublicKey: crypto.KeyObject;
  private readonly ed25519RawPublicKey: Buffer;
  public readonly keyId: string;
  public readonly algorithm = 'ML-DSA-65+Ed25519';

  constructor(private readonly configService: ConfigService) {
    const masterSeed = this.resolveMasterSeed();

    // Domain-separated HKDF derivation for independent PQ and classical keypairs
    const mlDsaSeed = new Uint8Array(
      crypto.hkdfSync('sha256', masterSeed, 'techstorm-pqc-cert-v1', 'fips204-ml-dsa-65', 32),
    );
    const ed25519Seed = Buffer.from(
      crypto.hkdfSync('sha256', masterSeed, 'techstorm-pqc-cert-v1', 'rfc8032-ed25519', 32),
    );

    const mlDsaKeys = ml_dsa65.keygen(mlDsaSeed);
    this.mlDsaPublicKey = mlDsaKeys.publicKey;
    this.mlDsaSecretKey = mlDsaKeys.secretKey;

    const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, ed25519Seed]);
    this.ed25519PrivateKey = crypto.createPrivateKey({
      key: pkcs8Der,
      format: 'der',
      type: 'pkcs8',
    });
    this.ed25519PublicKey = crypto.createPublicKey(this.ed25519PrivateKey);
    const spkiDer = this.ed25519PublicKey.export({ format: 'der', type: 'spki' }) as Buffer;
    this.ed25519RawPublicKey = spkiDer.subarray(spkiDer.length - 32);

    const fingerprint = crypto
      .createHash('sha256')
      .update(Buffer.from(this.mlDsaPublicKey))
      .update(this.ed25519RawPublicKey)
      .digest('hex')
      .slice(0, 12);
    this.keyId = `tsg-pqc-${fingerprint}`;

    this.logger.log(
      `Initialized Hybrid PQC Certificate Signer (${this.algorithm}, kid=${this.keyId})`,
    );
  }

  private resolveMasterSeed(): Buffer {
    const raw =
      this.configService.get<string>('PQC_CERT_SEED') ||
      process.env.PQC_CERT_SEED ||
      this.configService.get<string>('JWT_SECRET') ||
      process.env.JWT_SECRET;

    if (raw && raw.trim().length >= 32) {
      return crypto.createHash('sha256').update(raw.trim()).digest();
    }

    if (process.env.NODE_ENV === 'production') {
      throw new Error('PQC_CERT_SEED (or JWT_SECRET >= 32 chars) must be set in production.');
    }

    this.logger.warn('PQC_CERT_SEED not set; using deterministic local development seed.');
    return crypto.createHash('sha256').update('techstorm-dev-pqc-cert-seed').digest();
  }

  signPayload(canonicalPayloadJson: string): HybridSignatureResult {
    const msgBytes = new Uint8Array(Buffer.from(canonicalPayloadJson, 'utf8'));
    const mlDsaSig = ml_dsa65.sign(msgBytes, this.mlDsaSecretKey);
    const ed25519Sig = crypto.sign(null, Buffer.from(msgBytes), this.ed25519PrivateKey);

    return {
      algorithm: this.algorithm,
      keyId: this.keyId,
      mlDsaSignature: Buffer.from(mlDsaSig).toString('base64url'),
      ed25519Signature: ed25519Sig.toString('base64url'),
    };
  }

  verifyPayload(
    canonicalPayloadJson: string,
    mlDsaSignatureB64Url: string,
    ed25519SignatureB64Url: string,
  ): HybridVerificationResult {
    const msgBytes = new Uint8Array(Buffer.from(canonicalPayloadJson, 'utf8'));

    let mlDsa65Valid = false;
    try {
      const mlSigBytes = new Uint8Array(Buffer.from(mlDsaSignatureB64Url, 'base64url'));
      mlDsa65Valid = Boolean(ml_dsa65.verify(mlSigBytes, msgBytes, this.mlDsaPublicKey));
    } catch {
      mlDsa65Valid = false;
    }

    let ed25519Valid = false;
    try {
      const edSigBuf = Buffer.from(ed25519SignatureB64Url, 'base64url');
      ed25519Valid = crypto.verify(null, Buffer.from(msgBytes), this.ed25519PublicKey, edSigBuf);
    } catch {
      ed25519Valid = false;
    }

    return {
      valid: mlDsa65Valid && ed25519Valid,
      mlDsa65Valid,
      ed25519Valid,
      algorithm: this.algorithm,
      keyId: this.keyId,
    };
  }

  getPublicJwks() {
    return {
      keys: [
        {
          // RFC 9964 Algorithm Key Pair (AKP) for NIST FIPS 204 ML-DSA-65
          kty: 'AKP',
          alg: 'ML-DSA-65',
          use: 'sig',
          kid: `${this.keyId}#ml-dsa-65`,
          pub: Buffer.from(this.mlDsaPublicKey).toString('base64url'),
        },
        {
          // RFC 8037 Octet Key Pair (OKP) for Ed25519 hybrid defense-in-depth
          kty: 'OKP',
          crv: 'Ed25519',
          alg: 'EdDSA',
          use: 'sig',
          kid: `${this.keyId}#ed25519`,
          x: this.ed25519RawPublicKey.toString('base64url'),
        },
      ],
    };
  }
}
