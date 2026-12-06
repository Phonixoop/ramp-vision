/**
 * READ-ONLY "Users Sync" (کاربران همگام) API.
 *
 * Reproduces the desktop `FileScarpper → FormAddUsers → از دیتابیس` merge of
 * HRS personnel + Contract personnel, plus aggregate views for the dashboard.
 * Every procedure is a query; nothing inserts, updates or deletes.
 *
 * Auth follows this repo's v2 dashboard pages: `protectedProcedure` (the
 * dashboard layout already redirects unauthenticated visitors). This repo has no
 * page-level permission registry like the contract app, so no new key is added.
 */
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import {
  exportSyncUsers,
  filterOptions,
  listSyncUsers,
  presenceTrend,
  refreshSyncUsers,
  syncUsersDiagnostics,
} from "~/server/sync-users/service";

const jalaliYear = z.number().int().min(1300).max(1600);
const jalaliMonth = z.number().int().min(1).max(12);

const listInput = z.object({
  jalaliYear: jalaliYear.optional(),
  jalaliMonth: jalaliMonth.optional(),
  contractUploadDate: z
    .string()
    .regex(/^\d{4}\/\d{1,2}\/\d{1,2}$/u)
    .nullish(),
  provinces: z.array(z.string().trim().max(120)).max(50).nullish(),
  roles: z.array(z.string().trim().max(200)).max(200).nullish(),
  projectTypes: z.array(z.string().trim().max(120)).max(20).nullish(),
  source: z.enum(["all", "HRS", "Contract"]).default("all"),
  search: z.string().trim().max(100).nullish(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(10).max(500).default(50),
  sort: z.string().max(60).nullish(),
  dir: z.enum(["asc", "desc"]).default("asc"),
});

export const syncUsersRouter = createTRPCRouter({
  list: protectedProcedure
    .input(listInput)
    .query(async ({ input }) => listSyncUsers(input)),

  presenceTrend: protectedProcedure
    .input(
      z.object({
        jalaliYear,
        jalaliMonth,
        months: z.number().int().min(1).max(12).default(6),
      }),
    )
    .query(async ({ input }) =>
      presenceTrend(input.jalaliYear, input.jalaliMonth, input.months),
    ),

  filterOptions: protectedProcedure
    .input(
      z.object({
        jalaliYear: jalaliYear.optional(),
        jalaliMonth: jalaliMonth.optional(),
      }),
    )
    .query(async ({ input }) => filterOptions(input)),

  /** Every filtered row (capped), for CSV/Excel export and «کپی همه». */
  exportRows: protectedProcedure
    .input(
      listInput.extend({
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(10).max(500).optional(),
      }),
    )
    .query(async ({ input }) => exportSyncUsers(input)),

  /**
   * Drop the in-process snapshot and the external connection pools so the next
   * read hits both databases again. Still read-only: nothing is written to
   * either database.
   */
  refresh: protectedProcedure.mutation(async () => {
    await refreshSyncUsers();
    return { ok: true as const };
  }),

  diagnostics: protectedProcedure.query(async () => syncUsersDiagnostics()),
});
