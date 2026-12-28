import { Module } from '@nestjs/common';
import { AccountDeletionAdminController, AccountDeletionController } from './api/account-deletion.controller';
import { AccountDeletionService } from './application/account-deletion.service';
import { GetMeUseCase } from './application/get-me.use-case';
import { BootstrapCustomerProfileUseCase } from './application/bootstrap-customer-profile.use-case';
import { MeController } from './api/me.controller';
import { CustomerProfileController } from './api/customer-profile.controller';
import { IdentityRepository } from './infrastructure/identity.repository';

/**
 * IdentityModule — authz integration, /v1/me, and customer profile bootstrap.
 */
@Module({
  controllers: [MeController, CustomerProfileController, AccountDeletionController, AccountDeletionAdminController],
  providers: [GetMeUseCase, BootstrapCustomerProfileUseCase, IdentityRepository, AccountDeletionService],
  exports: [GetMeUseCase, BootstrapCustomerProfileUseCase],
})
export class IdentityModule {}
