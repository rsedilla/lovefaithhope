import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { type Principal, Public, Roles, STAFF_ROLES, SessionStage } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import {
  Accepted,
  AuthenticatorFinishDto,
  AuthenticatorStartResult,
  ChangeEmailDto,
  ConfirmEmailDto,
  EmailOnlyDto,
  InviteDto,
  InviteResult,
  NewRecoveryCodesDto,
  RecoveryCodeCount,
  RecoveryCodesResult,
  ResetPasswordDto,
  SecondFactorDto,
  SessionInfo,
  SignInDto,
  SignInResult,
  SignUpDto,
  VerifyEmailDto,
} from './auth.dto.js';
import { AnswerTime } from './answer-time.js';
import { AuthService, areaOf } from './auth.service.js';
import { SESSION_COOKIE, clearSessionCookie, readSessionId, setSessionCookie } from './cookie.js';
import { AuthIpLimitGuard, CurrentPrincipal } from './session.guard.js';

// /api/v1/auth (SKILL.md §3; build plan Increment 1). Request bodies are whitelisted DTOs (§11.6). Codes, passwords and
// the session ID are never logged (§10.8).
//
// Whether an email has an account (§3.15). Six signed-out routes take an email: sign-in, sign-up, verify-email,
// verify-email/resend, forgot-password and reset-password. The status, text and headers of their answers don't say it,
// unless the sender has the account's password or its emailed code (ADR 0067). Known exceptions, all accepted (ADR 0070):
//   - at sign-in: the account's row stays locked for over 2 s (429 with no Retry-After); failures by someone else
//     already count, so the 429 comes before the sender's 5th try; an API restart forgets the pause of an email with no
//     account only, and so does a flood of over 50,000 other emails within 15 minutes, which fills the list they are kept
//     in (limits.ts).
// These six answer no sooner than 1 second, except a success that proves the sender has the password or the code, and a
// refusal before the work starts (a malformed body, the per-IP limit). So on them the time can show an account only when
// the work takes over 1 second: a busy server, or an account whose row is locked (ADR 0068, answer-time.ts).
// Change of email (POST /auth/email, signed in) does not wait yet, and can still show whether the new address has an
// account. STATUS.md lists it for the owner to decide.

const ALL_ROLES = ['parent', 'therapist', 'coordinator', 'admin'] as const;
const reqIdOf = (res: Response): string => res.locals.reqId as string;

@ApiTags('auth')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly answerTime: AnswerTime,
  ) {}

  /** Step 1: email and password. Staff get stage `second_factor` and reach nothing else until step 2 (§3.13). */
  @Public()
  @Post('sign-in')
  @HttpCode(200)
  @UseGuards(AuthIpLimitGuard)
  @ApiOkResponse({ type: SignInResult, description: 'Signed in; sets the session cookie.' })
  @ApiProblems(400, 401, 403, 415, 429)
  async signIn(
    @Body() body: SignInDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    const result = await this.answerTime.holdErrors(() =>
      this.auth.signIn(body.email, body.password, readSessionId(req), reqIdOf(res)),
    );
    setSessionCookie(res, result.sessionId, result.maxAgeSeconds);
    return { stage: result.stage, area: result.area };
  }

  /** Step 2 for staff: the authenticator code, or one recovery code (§3.13, §3.14). */
  @SessionStage('second_factor')
  @Post('second-factor')
  @HttpCode(200)
  @UseGuards(AuthIpLimitGuard)
  @ApiOkResponse({ type: SignInResult })
  @ApiProblems(400, 401, 403, 415, 429)
  async secondFactor(
    @Body() body: SecondFactorDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    await this.auth.secondFactor(principal, body.code, body.recoveryCode, reqIdOf(res));
    return { stage: 'ready', area: 'staff' };
  }

  /**
   * First authenticator set-up, step 1 (§3.13, ADR 0044): a new key for the QR code and the setup key. Nothing is
   * stored; the page keeps `sealedKey` in memory. 409 `authenticator_already_set_up` once set up (A-06c).
   */
  @SessionStage('enrol', 'second_factor', 'ready')
  @Post('authenticator/start')
  @HttpCode(200)
  @UseGuards(AuthIpLimitGuard)
  @ApiOkResponse({ type: AuthenticatorStartResult })
  @ApiProblems(401, 403, 409, 415, 429)
  startAuthenticator(@CurrentPrincipal() principal: Principal): Promise<AuthenticatorStartResult> {
    return this.auth.startAuthenticator(principal);
  }

  /**
   * First authenticator set-up, step 2: the first code and the sealed key; the current password only when this
   * session is 5 minutes old or more (400 `password_required`). Verifies this session and answers the first 10
   * recovery codes, shown once. 400 `setup_expired`, `second_factor_invalid` (not counted), `password_wrong`.
   */
  @SessionStage('enrol', 'second_factor', 'ready')
  @Post('authenticator/finish')
  @HttpCode(200)
  @UseGuards(AuthIpLimitGuard)
  @ApiOkResponse({ type: RecoveryCodesResult })
  @ApiProblems(400, 401, 403, 409, 415, 429)
  async finishAuthenticator(
    @Body() body: AuthenticatorFinishDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RecoveryCodesResult> {
    return { codes: await this.auth.finishAuthenticator(principal, body.code, body.sealedKey, body.currentPassword, reqIdOf(res)) };
  }

  /** How many recovery codes are left, and the size of the set (ADR 0045 Decision 2). Numbers only. */
  @Roles(...STAFF_ROLES)
  @Get('recovery-codes')
  @ApiOkResponse({ type: RecoveryCodeCount })
  @ApiProblems(401, 403)
  recoveryCodeCount(@CurrentPrincipal() principal: Principal): Promise<RecoveryCodeCount> {
    return this.auth.recoveryCodeCount(principal);
  }

  /**
   * A new set of 10 recovery codes; the old set stops working and a notice email is queued (§3.13, ADR 0045).
   * Always needs the current password. No Idempotency-Key: a retry makes another set, which the page shows.
   */
  @Roles(...STAFF_ROLES)
  @Post('recovery-codes')
  @HttpCode(200)
  @UseGuards(AuthIpLimitGuard)
  @ApiOkResponse({ type: RecoveryCodesResult })
  @ApiProblems(400, 401, 403, 415, 429)
  async newRecoveryCodes(
    @Body() body: NewRecoveryCodesDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RecoveryCodesResult> {
    return { codes: await this.auth.newRecoveryCodes(principal, body.currentPassword, reqIdOf(res)) };
  }

  /** Ends this device's session (§3.10). Works with or without a live session; always clears the cookie. */
  @Public()
  @Post('sign-out')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Signed out.' })
  @ApiProblems(403, 415)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.signOut(readSessionId(req), reqIdOf(res));
    clearSessionCookie(res);
  }

  /** Ends every session of the signed-in person, on every device (§3.10). */
  @Roles(...ALL_ROLES)
  @Post('sign-out-everywhere')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Signed out everywhere.' })
  @ApiProblems(401, 403, 415)
  async signOutEverywhere(
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.signOutEverywhere(principal, reqIdOf(res));
    clearSessionCookie(res);
  }

  /** Who is signed in on this device, and which sign-in step they are at. */
  @SessionStage('ready', 'second_factor', 'enrol')
  @Get('session')
  @ApiOkResponse({ type: SessionInfo })
  @ApiProblems(401)
  session(@CurrentPrincipal() principal: Principal): SessionInfo {
    return {
      stage: principal.stage,
      area: areaOf(principal.role),
      displayName: principal.displayName,
      email: principal.email,
      role: principal.role,
    };
  }

  /**
   * Parent sign-up with the clinic's invite code; there is no sign-up without one (§3.20, §3.21, ADR 0027).
   * The code is checked with the email: one that isn't live for that email gets 400 `invite_invalid`, whatever the
   * reason (ADR 0071). It is redeemed after the email is verified and the parent signs in (POST /auth/invite). With a
   * live code the answer is the same whether or not the email already has an account (§3.15); an account that still
   * waits gets a new emailed code. The name and the password are not taken here (ADR 0072).
   */
  @Public()
  @Post('sign-up')
  @HttpCode(202)
  @UseGuards(AuthIpLimitGuard)
  @ApiAcceptedResponse({ type: Accepted })
  @ApiProblems(400, 403, 415, 429)
  async signUp(@Body() body: SignUpDto, @Res({ passthrough: true }) res: Response): Promise<Accepted> {
    await this.answerTime.holdAll(() =>
      this.auth.signUp(body.inviteCode, body.email, reqIdOf(res)),
    );
    return { status: 'accepted' };
  }

  /**
   * The end of parent sign-up: the emailed code, the name and the password, saved together (ADR 0072). Starts no session.
   * 400 `validation_failed` for the password uses up neither the code nor a try; 400 `code_invalid` is the one answer for
   * everything else that fails. During a cool-down only the right code gets 429 (§3.15).
   */
  @Public()
  @Post('verify-email')
  @HttpCode(204)
  @UseGuards(AuthIpLimitGuard)
  @ApiNoContentResponse({ description: 'Email confirmed, name and password saved; the account can sign in.' })
  @ApiProblems(400, 403, 415, 429)
  async verifyEmail(@Body() body: VerifyEmailDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.answerTime.holdErrors(() =>
      this.auth.verifyEmail(body.email, body.code, body.displayName, body.password, reqIdOf(res)),
    );
  }

  /** A new code for a parent account that still waits; the same answer for any email, also when nothing is sent (§3.15). */
  @Public()
  @Post('verify-email/resend')
  @HttpCode(202)
  @UseGuards(AuthIpLimitGuard)
  @ApiAcceptedResponse({ type: Accepted })
  @ApiProblems(400, 403, 415, 429)
  async resendVerification(@Body() body: EmailOnlyDto, @Res({ passthrough: true }) res: Response): Promise<Accepted> {
    await this.answerTime.holdAll(() => this.auth.resendVerification(body.email, reqIdOf(res)));
    return { status: 'accepted' };
  }

  /**
   * Sends a reset code to an active account, or the first-password code to a staff account that has no
   * password yet (§4.23, ADR 0035). The same answer in every case, also when nothing is sent (§3.15).
   */
  @Public()
  @Post('forgot-password')
  @HttpCode(202)
  @UseGuards(AuthIpLimitGuard)
  @ApiAcceptedResponse({ type: Accepted })
  @ApiProblems(400, 403, 415, 429)
  async forgotPassword(@Body() body: EmailOnlyDto, @Res({ passthrough: true }) res: Response): Promise<Accepted> {
    await this.answerTime.holdAll(() => this.auth.forgotPassword(body.email, reqIdOf(res)));
    return { status: 'accepted' };
  }

  /**
   * Sets a new password with the emailed code; staff also give the second factor (§3.16). Ends all sessions.
   * For a staff account nobody has claimed yet, the code is its set_password code: this sets the first
   * password and activates the account, and starts no session (ADR 0035, ADR 0044 Decision 1). During a cool-down
   * only the right emailed code gets 429; a wrong one gets the answer of an email with no account (ADR 0067).
   */
  @Public()
  @Post('reset-password')
  @HttpCode(204)
  @UseGuards(AuthIpLimitGuard)
  @ApiNoContentResponse({ description: 'Password changed; every session of the account has ended.' })
  @ApiProblems(400, 403, 415, 429)
  async resetPassword(@Body() body: ResetPasswordDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.answerTime.holdErrors(() =>
      this.auth.resetPassword(body.email, body.code, body.newPassword, body.totpCode, body.recoveryCode, reqIdOf(res)),
    );
    clearSessionCookie(res);
  }

  /** Change of email, step 1: current password, then a code goes to the new address (§3.17). */
  @Roles(...ALL_ROLES)
  @Post('email')
  @HttpCode(202)
  @UseGuards(AuthIpLimitGuard)
  @ApiAcceptedResponse({ type: Accepted })
  @ApiProblems(400, 401, 403, 415, 429)
  async requestEmailChange(
    @Body() body: ChangeEmailDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Accepted> {
    await this.auth.requestEmailChange(principal, body.currentPassword, body.newEmail, reqIdOf(res));
    return { status: 'accepted' };
  }

  /** Change of email, step 2: the code from the new address. A notice goes to the old one (§3.17). */
  @Roles(...ALL_ROLES)
  @Post('email/confirm')
  @HttpCode(204)
  @UseGuards(AuthIpLimitGuard)
  @ApiNoContentResponse({ description: 'Email changed.' })
  @ApiProblems(400, 401, 403, 409, 415, 429)
  async confirmEmailChange(
    @Body() body: ConfirmEmailDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.confirmEmailChange(principal, body.code, reqIdOf(res));
  }

  /** Links the signed-in parent to the clinic's family record with an invite code (§3.20, §3.21). */
  @Roles('parent')
  @Post('invite')
  @HttpCode(200)
  @UseGuards(AuthIpLimitGuard)
  @ApiOkResponse({ type: InviteResult })
  @ApiProblems(400, 401, 403, 409, 415, 429)
  async redeemInvite(
    @Body() body: InviteDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<InviteResult> {
    await this.auth.redeemInvite(principal, body.inviteCode, reqIdOf(res));
    return { result: 'linked' };
  }
}
