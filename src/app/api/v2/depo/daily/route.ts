import {
  cacheKey,
  cached,
  parseQuery,
  requireRouteContext,
  respondJson,
  routeHandler,
} from "~/server/ramp-performance/route-helpers";
import { depoTableQuerySchema } from "~/server/ramp-performance/params";
import { getDepoDaily } from "~/server/ramp-performance/depo";

/**
 * Per-day rows behind the range the table collapses.
 *
 * The monthly table answers "how much depo did this service have in the whole
 * month"; it cannot answer "which days did this service actually appear on",
 * which is exactly what tells us a service name showed up only for a few days
 * and therefore needs a robot rule. Keeping this as its own endpoint lets the
 * calendar rail load once per range while paging the grid never touches it.
 */
export const GET = routeHandler(async (request) => {
  const context = await requireRouteContext();
  const url = new URL(request.url);
  const query = parseQuery(depoTableQuerySchema, url.searchParams);

  const key = cacheKey("depo-daily", context.scope.permittedCities, {
    periodType: query.periodType,
    dates: query.dates,
    cities: query.cities,
    services: query.services,
    billTypes: query.billTypes,
    caseTypes: query.caseTypes,
  });

  const body = await cached(key, 120_000, () =>
    getDepoDaily(query, context.scope.permittedCities),
  );

  return respondJson(request, body);
});
