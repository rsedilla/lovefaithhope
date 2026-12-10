import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { type Principal, Roles, STAFF_ROLES } from '../common/access.js';
import { ApiProblems } from '../common/openapi.js';
import { ProblemException } from '../common/problem.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { CurrentPrincipal } from '../auth/session.guard.js';
import {
  AddTimeOffDto,
  AppointmentLink,
  AppointmentParams,
  Calendar,
  CalendarQuery,
  Conflicts,
  LinkDto,
  LinkToOpen,
  PeriodQuery,
  ReplaceDayDto,
  TherapistChoices,
  TherapistLink,
  TherapistParams,
  TimeOffAdded,
  TimeOffList,
  TimeOffParams,
  WeekdayParams,
  WeeklyHours,
} from './schedule.dto.js';
import { ScheduleService } from './schedule.service.js';

// /api/v1/staff: availability, time off, Zoom links and the calendar (build plan Increment 2; PRD FR-33, FR-34).
// Staff only, second step done (SKILL.md §3.13, §4.3, permission case 10). `:therapistId` is `me` or an ID: a
// therapist reaches only their own row, coordinators and admins any (§4.2), and the answer for someone else's
// row is the same 404 as for a row that doesn't exist (§4.4). Nothing here is cached (§9.8): the request
// middleware sends `Cache-Control: no-store` on every answer.

const reqIdOf = (res: Response): string => res.locals.reqId as string;

@ApiTags('staff')
@ApiCookieAuth(SESSION_COOKIE)
@Roles(...STAFF_ROLES)
@Controller('staff')
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  /** Whose schedule this account may open: a therapist gets only their own row, the office every therapist. */
  @Get('therapists')
  @ApiOkResponse({ type: TherapistChoices })
  @ApiProblems(401, 403)
  async therapists(
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TherapistChoices> {
    return { therapists: await this.schedule.therapists(principal, reqIdOf(res)) };
  }

  @Get('therapists/:therapistId/weekly-hours')
  @ApiOkResponse({ type: WeeklyHours })
  @ApiProblems(400, 401, 403, 404)
  weeklyHours(
    @Param() p: TherapistParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<WeeklyHours> {
    return this.schedule.weeklyHours(principal, reqIdOf(res), p.therapistId);
  }

  /** Replaces one weekday's hours from `startingOn`. Booked sessions never move. */
  @Put('therapists/:therapistId/weekly-hours/:isoWeekday')
  @ApiOkResponse({ type: WeeklyHours })
  @ApiProblems(400, 401, 403, 404, 409, 415)
  replaceDay(
    @Param() p: WeekdayParams,
    @Body() body: ReplaceDayDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<WeeklyHours> {
    return this.schedule.replaceDay(principal, reqIdOf(res), p.therapistId, p.isoWeekday, body.blocks, body.startingOn);
  }

  @Get('therapists/:therapistId/time-off')
  @ApiOkResponse({ type: TimeOffList })
  @ApiProblems(400, 401, 403, 404)
  timeOff(
    @Param() p: TherapistParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TimeOffList> {
    return this.schedule.timeOff(principal, reqIdOf(res), p.therapistId);
  }

  /** The booked sessions a period would cover: the warning shown before time off is saved (§6.13). */
  @Get('therapists/:therapistId/time-off/conflicts')
  @ApiOkResponse({ type: Conflicts })
  @ApiProblems(400, 401, 403, 404)
  async conflicts(
    @Param() p: TherapistParams,
    @Query() q: PeriodQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Conflicts> {
    return { conflicts: await this.schedule.conflicts(principal, reqIdOf(res), p.therapistId, q.start, q.end) };
  }

  /** Adds time off. It saves even over booked sessions and lists them (§6.13); overlapping time off gets 409. */
  @Post('therapists/:therapistId/time-off')
  @ApiCreatedResponse({ type: TimeOffAdded })
  @ApiProblems(400, 401, 403, 404, 409, 415)
  addTimeOff(
    @Param() p: TherapistParams,
    @Body() body: AddTimeOffDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TimeOffAdded> {
    return this.schedule.addTimeOff(principal, reqIdOf(res), p.therapistId, body.start, body.end, body.kind);
  }

  @Delete('therapists/:therapistId/time-off/:timeOffId')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiProblems(400, 401, 403, 404, 415)
  removeTimeOff(
    @Param() p: TimeOffParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    return this.schedule.removeTimeOff(principal, reqIdOf(res), p.therapistId, p.timeOffId);
  }

  /** The therapist's usual Zoom link: the site name and when it was saved, never the link (§7.8). */
  @Get('therapists/:therapistId/zoom-link')
  @ApiOkResponse({ type: TherapistLink })
  @ApiProblems(400, 401, 403, 404)
  usualLink(
    @Param() p: TherapistParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TherapistLink> {
    return this.schedule.usualLink(principal, reqIdOf(res), p.therapistId);
  }

  @Put('therapists/:therapistId/zoom-link')
  @ApiOkResponse({ type: TherapistLink })
  @ApiProblems(400, 401, 403, 404, 415)
  saveUsualLink(
    @Param() p: TherapistParams,
    @Body() body: LinkDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TherapistLink> {
    return this.schedule.saveUsualLink(principal, reqIdOf(res), p.therapistId, body.url);
  }

  /** "Test link": the link itself, to open at once. Each call is written to the access log. */
  @Post('therapists/:therapistId/zoom-link/open')
  @HttpCode(200)
  @ApiOkResponse({ type: LinkToOpen })
  @ApiProblems(400, 401, 403, 404, 415)
  async openUsualLink(
    @Param() p: TherapistParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LinkToOpen> {
    const url = await this.schedule.openUsualLink(principal, reqIdOf(res), p.therapistId);
    if (!url) {
      throw new ProblemException(404, 'not_found', 'We couldn’t find that.');
    }
    return { url };
  }

  /** Day, week or month of one therapist: sessions with their seats, and the times families can't book. */
  @Get('therapists/:therapistId/calendar')
  @ApiOkResponse({ type: Calendar })
  @ApiProblems(400, 401, 403, 404)
  calendar(
    @Param() p: TherapistParams,
    @Query() q: CalendarQuery,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Calendar> {
    return this.schedule.calendar(principal, reqIdOf(res), p.therapistId, q.view, q.date);
  }

  /** Which link one session uses (its own or the usual one): site name only, never the link. */
  @Get('appointments/:appointmentId/zoom-link')
  @ApiOkResponse({ type: AppointmentLink })
  @ApiProblems(400, 401, 403, 404)
  appointmentLink(
    @Param() p: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AppointmentLink> {
    return this.schedule.appointmentLink(principal, reqIdOf(res), p.appointmentId);
  }

  /** A different link for this one online session (§7.2, §7.6). */
  @Put('appointments/:appointmentId/zoom-link')
  @ApiOkResponse({ type: AppointmentLink })
  @ApiProblems(400, 401, 403, 404, 409, 415)
  saveAppointmentLink(
    @Param() p: AppointmentParams,
    @Body() body: LinkDto,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AppointmentLink> {
    return this.schedule.setAppointmentLink(principal, reqIdOf(res), p.appointmentId, body.url);
  }

  /** "Use your usual link again": removes the session's own link. */
  @Delete('appointments/:appointmentId/zoom-link')
  @HttpCode(200)
  @ApiOkResponse({ type: AppointmentLink })
  @ApiProblems(400, 401, 403, 404, 415)
  removeAppointmentLink(
    @Param() p: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AppointmentLink> {
    return this.schedule.setAppointmentLink(principal, reqIdOf(res), p.appointmentId, null);
  }

  /**
   * "Open Zoom" for one session: the link itself, to open at once. Only for someone in the appointment's scope
   * and a confirmed online session (lfh.join_link, §7.4-7.6); anything else is 404. Every call is logged.
   */
  @Post('appointments/:appointmentId/zoom-link/open')
  @HttpCode(200)
  @ApiOkResponse({ type: LinkToOpen })
  @ApiProblems(400, 401, 403, 404, 415)
  async openAppointmentLink(
    @Param() p: AppointmentParams,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LinkToOpen> {
    const url = await this.schedule.openAppointmentLink(principal, reqIdOf(res), p.appointmentId);
    if (!url) {
      throw new ProblemException(404, 'not_found', 'We couldn’t find that.');
    }
    return { url };
  }
}
