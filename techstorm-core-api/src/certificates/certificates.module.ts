import { Module } from '@nestjs/common';
import { CertificatesController } from './certificates.controller';
import { CertificatesService } from './certificates.service';
import { PqcCryptoService } from './pqc-crypto.service';

@Module({
  controllers: [CertificatesController],
  providers: [PqcCryptoService, CertificatesService],
  exports: [PqcCryptoService, CertificatesService],
})
export class CertificatesModule {}
