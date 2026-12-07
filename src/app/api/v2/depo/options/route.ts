import {
  cacheKey,
  cached,
  parseQuery,
  requireRouteContext,
  respondJson,
  routeHandler,
} from "~/server/ramp-performance/route-helpers";
import { depoTableQuerySchema } from "~/server/ramp-performance/params";
import { getDepoOptions } from "~/server/ramp-performance/depo";

/**
 * Depo filter facets (cities, services, bill types, case types).
 *
 * Accepts the same query as the grid because the facets are scoped to it: each
 * list only offers values that exist under the *other* active filters and the
 * selected period. Paging/sorting are parsed for schema parity but never reach
 * the cache key — they cannot change which values are offerable.
 */
export const GET = routeHandler(async (request) => {
  const context = await requireRouteContext();
  const url = new URL(request.url);
  const query = parseQuery(depoTableQuerySchema, url.searchParams);

  const key = cacheKey("depo-options", context.scope.permittedCities, {
    periodType: query.periodType,
    dates: query.dates,
    cities: query.cities,
    services: query.services,
    billTypes: query.billTypes,
    caseTypes: query.caseTypes,
  });

  const body = await cached(key, 120_000, () =>
    getDepoOptions(query, context.scope.permittedCities),
  );

  return respondJson(request, body);
});
