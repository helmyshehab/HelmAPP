import { Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Roles } from '../../../common/auth/roles.decorator';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import { AccountDeletionService } from '../application/account-deletion.service';

@Controller('customer/profile/deletion')
export class AccountDeletionController {
  constructor(@Inject(AccountDeletionService) private readonly deletion: AccountDeletionService) {}

  @Get()
  async get(@CurrentUser() user: AuthPrincipal) {
    return { request: await this.deletion.getRequest(user.userId) };
  }

  @Post()
  @HttpCode(202)
  request(@CurrentUser() user: AuthPrincipal) {
    return this.deletion.request(user.userId);
  }
}

@Controller('admin/account-deletions')
@Roles('administrator', 'super-administrator')
export class AccountDeletionAdminController {
  constructor(@Inject(AccountDeletionService) private readonly deletion: AccountDeletionService) {}

  @Get()
  list() {
    return this.deletion.listOpen();
  }

  @Post(':userId/fulfill')
  @HttpCode(200)
  fulfill(
    @CurrentUser() admin: AuthPrincipal,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.deletion.fulfill(userId, admin.userId);
  }
}
