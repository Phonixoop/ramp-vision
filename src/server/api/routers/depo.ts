import { z } from "zod";
import { mssqlQuery } from "~/server/db/mssql-pool";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import moment from "jalali-moment";
import { getEnglishToPersianCity } from "~/utils/util";
import { expandDepoCityRequest } from "~/utils/depo-cities";
import {
  expandPermittedCities,
  resolveCityFilter,
} from "~/server/ramp-performance/permissions";

import { generateWhereClause, getPermission } from "~/server/server-utils";
import { TremorColor } from "~/types";

import { ServiceNames } from "~/constants/depo";
import {
  calculateDepoCompleteTime,
  extractYearAndMonth,
  getDatesBetweenTwoDates,
  getDatesForLastMonth,
  getSecondOrLaterDayOfNextMonth,
  getWeekOfMonth,
} from "~/utils/date-utils";

function getDepoPermittedCities(permissions: {
  id: string;
  subPermissions?: { isActive?: boolean; enLabel?: string }[];
}[]): string[] {
  const granted =
    permissions
      .find((permission) => permission.id === "ViewCities")
      ?.subPermissions?.filter((permission) => permission.isActive)
      .map((permission) => permission.enLabel ?? "")
      .filter(Boolean) ?? [];
  return expandPermittedCities(granted);
}

export const depoRouter = createTRPCRouter({
  getAll: protectedProcedure
    .input(
      z.object({
        // limit: z.number().min(1).max(100).nullish().default(10),
        // cursor: z.string().nullish(),
        periodType: z
          .string(z.enum(["روزانه", "هفتگی", "ماهانه"]))
          .default("روزانه"),
        filter: z.object({
          ServiceName: z.array(z.string()).nullish(),
          CityName: z.array(z.string()).nullish(),
          BillType: z.array(z.string()).nullish(),
          CaseType: z.array(z.string()).nullish(),
          Start_Date: z.array(z.string()).min(1).max(10),
        }),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        // Connect to SQL Server

        // Parse the input date

        let finalResult = [];
        const permissions = await getPermission({ ctx });

        const cities = getDepoPermittedCities(permissions);

        let filter = input.filter;
        // // temprory
        // filter.Start_Date = filter.Start_Date.filter((date) => {
        //   const m = moment(date, "jYYYY/jMM/jDD");
        //   m.locale("fa");
        //   console.log(m.isSameOrBefore(moment("1402/08/06", "jYYYY/jMM/jDD")));
        //   return m.isSameOrBefore(moment("1402/08/06", "jYYYY/jMM/jDD"));
        // });
        // if (filter.Start_Date.length <= 0)
        //   return {
        //     periodType: input.periodType,
        //     result: [],
        //   };
        // // end temprory
        const requestedCities = expandDepoCityRequest(filter.CityName);
        filter.CityName = resolveCityFilter(requestedCities, cities);
        if (requestedCities?.length && !filter.CityName.length) {
          return {
            periodType: input.periodType,
            snapshotDate: null,
            snapshotOutsideSelection: false,
            result: [],
          };
        }

        const preName = "depos";
        let queryStart = `
`;

        let dbName = preName;
        let whereClause = "";
        /** Set only in monthly mode: the day the DepoCount snapshot came from. */
        let snapshotDate: string | null = null;
        /** Monthly only: true when that day is the global `MAX` fallback. */
        let snapshotIsFallback = false;

        if (input.periodType === "روزانه") {
          const dates = filter.Start_Date;
          // Convert date list to a SQL-safe list of N-prefixed quoted strings
          const dateList = dates.map((d) => `N'${d}'`).join(", ");

          // For DepoCount, pick a specific date (you used `at(-2)` before)
          const depoDate = dates.at(-1); // Optional: add fallback logic if needed

          queryStart = `
           USE RAMP_Daily;
           
           SELECT 
             DISTINCT 
             depos.ServiceName,
             depos.CityName,
             depos.BillType,
             depos.CaseType,
             -- Required by the "بازه گزارش" column. The query groups by
             -- Start_Date, so it is available; without selecting it the daily
             -- view had no date to show and rendered an empty cell.
             Start_Date,
           
             SUM(CASE 
               WHEN Start_Date IN (${dateList}) THEN depos.EntryCount 
               ELSE 0 
             END) AS EntryCount,
           
             SUM(CASE 
               WHEN Start_Date IN (${dateList}) THEN depos.Capicity 
               ELSE 0 
             END) AS Capicity,
           
             SUM(CASE 
               WHEN Start_Date = N'${depoDate}' THEN depos.DepoCount 
               ELSE 0 
             END) AS DepoCount
           
           FROM 
             depos
           `;

          whereClause = generateWhereClause(filter);
          whereClause += ` Group By ServiceName,CityName,BillType,CaseType,Start_Date ORDER BY CityName`;
        } else if (input.periodType === "هفتگی") {
          const dates = getDatesBetweenTwoDates(
            filter.Start_Date[0],
            filter.Start_Date[1],
          );

          // Convert date list to a SQL-safe list of N-prefixed quoted strings
          const dateList = dates.map((d) => `N'${d}'`).join(", ");

          // For DepoCount, pick a specific date (you used `at(-2)` before)
          const depoDate = dates.at(-2); // Optional: add fallback logic if needed

          queryStart = `
          USE RAMP_Daily;
          
          SELECT 
            DISTINCT 
            depos.ServiceName,
            depos.CityName,
            depos.BillType,
            depos.CaseType,
          
            SUM(CASE 
              WHEN Start_Date IN (${dateList}) THEN depos.EntryCount 
              ELSE 0 
            END) AS EntryCount,
          
            SUM(CASE 
              WHEN Start_Date IN (${dateList}) THEN depos.Capicity 
              ELSE 0 
            END) AS Capicity,
          
            SUM(CASE 
              WHEN Start_Date = N'${depoDate}' THEN depos.DepoCount 
              ELSE 0 
            END) AS DepoCount
          
          FROM 
            depos
          `;

          filter.Start_Date = dates;

          whereClause = generateWhereClause(filter);
          whereClause += ` GROUP BY CityName, ServiceName, BillType, CaseType ORDER BY CityName`;
        } else if (input.periodType === "ماهانه") {
          filter.Start_Date = filter.Start_Date.map((d) => {
            return extractYearAndMonth(d);
          });

          let dates = filter.Start_Date.map((d) => {
            const _d = d.split("/");

            return `${_d[0]}/${_d[1]}/%`;
          });

          const date = filter.Start_Date.at(-1).split("/");

          const secondDayOfNextMonth = getSecondOrLaterDayOfNextMonth(
            parseInt(date[0]),
            parseInt(date[1]),
          );

          const selectedMonthsCondition = dates
            .map((date) => `Start_Date LIKE '${date}'`)
            .join(" OR ");

          const dateResult = await mssqlQuery(`

                 use RAMP_Daily
                  SELECT TOP 1 
              COALESCE(
                (SELECT MAX(Start_Date) FROM depos WHERE Start_Date = '${secondDayOfNextMonth}'),
                (SELECT MAX(Start_Date) FROM depos)
              ) AS LastDate,
              CASE WHEN EXISTS (
                SELECT 1 FROM depos WHERE ${selectedMonthsCondition}
              ) THEN 1 ELSE 0 END AS HasSelectedMonthRows
            FROM depos
            `);

          const lastDate = dateResult.recordset[0].LastDate;
          const lastDateMonth = lastDate.split("/")[1];
          const datesMonths = dates.map((date) => date.split("/")[1]);

          /**
           * Whether the table actually holds rows for the selected month(s).
           *
           * This is asked directly instead of being inferred from the anchor
           * day. `lastDate` is the anchor (2nd of the next month) when it has
           * loaded, otherwise the global `MAX`, and the global `MAX` routinely
           * sits just past a fully-loaded month — e.g. آبان is complete through
           * 1405/08/30 while `MAX` is 1405/09/01 and the 1405/09/02 anchor has
           * not arrived. Inferring "no data" from those two dates therefore
           * flagged loaded months as empty.
           */
          const hasSelectedMonthRows =
            dateResult.recordset[0].HasSelectedMonthRows === true ||
            dateResult.recordset[0].HasSelectedMonthRows === 1;

          /**
           * The day the `DepoCount` snapshot was taken from.
           *
           * `DepoCount` is a point-in-time measure, so its row must be inside the
           * scanned set for `SUM(CASE WHEN Start_Date = lastDate …)` to see it.
           * That is why the anchor day is added to the WHERE below whenever it is
           * not already part of the selected months — unchanged v1 behaviour.
           */
          snapshotDate = lastDate;

          /**
           * Whether the numbers on screen come from a day outside the selection.
           *
           * The selection has its own rows in the common case (a completed month,
           * or the newest month while it is still loading): the label is accurate
           * and nothing needs flagging. Only a month that holds no rows at all is
           * a fallback — its numbers are the newest day in the table, taken from
           * another month, and the client must say so.
           */
          snapshotIsFallback = !hasSelectedMonthRows;

          const likeConditionsGeneral = [
            ...dates,
            ...(datesMonths.includes(lastDateMonth) ? [] : [lastDate]),
          ]
            .map((date) => `Start_Date LIKE '${date}' `)
            .join(" OR ");

          const likeConditionsForEachProperty = [...dates]
            .map((date) => `Start_Date LIKE '${date}' `)
            .join(" OR ");
          // const secondDate = secondDayOfNextMonth.split("/");
          whereClause = generateWhereClause(
            filter,
            ["Start_Date"],
            undefined,
            `(${likeConditionsGeneral})` + " AND ",
          );
          whereClause += ` group by ServiceName,BillType,CaseType,CityName ORDER BY CityName`;

          // const lastWeek = getFirstSaturdayOfLastWeekOfMonth(
          //   parseInt(date[0]),
          //   parseInt(date[1]),
          // );

          // console.log(date, lastWeek);
          // const monthName = moment()
          //   .locale("fa")
          //   .month(parseInt(date[1]) - 1)
          //   .format("MMMM");
          // queryStart = `
          // SELECT distinct depos.ServiceName,depos.CityName,depos.BillType,SUM(depos.EntryCount) AS EntryCount ,SUM(depos.Capicity) AS Capicity,
          // SUM(CASE WHEN Start_Date = '${lastWeek}' THEN DepoCount ELSE 0 END) AS DepoCount

          // FROM
          // `;

          queryStart = `
          SELECT distinct ServiceName,CityName,BillType,CaseType,

               SUM(CASE 
              WHEN ${likeConditionsForEachProperty} 
              THEN EntryCount 
              ELSE 0 
          END) AS EntryCount,


          SUM(CASE 
             WHEN ${likeConditionsForEachProperty} 
              THEN Capicity 
              ELSE 0 
          END) AS Capicity,
              SUM(CASE WHEN Start_Date = '${lastDate}' THEN DepoCount ELSE 0 END) AS DepoCount

		    FROM 
          `;
        }

        let query = `
        ${queryStart}
        ${dbName} 
        ${whereClause}
        `;
        console.log(query);
        const result = await mssqlQuery(query);

        if (input.periodType === "روزانه") {
          finalResult = result.recordsets[0];
        }
        if (input.periodType === "هفتگی") {
          const date = filter.Start_Date[0].split("/");

          const monthName = moment()
            .locale("fa")
            .month(parseInt(date[1]) - 1)
            .format("MMMM");

          const weekNumber = getWeekOfMonth(filter.Start_Date[0]);
          const weekName = `هفته ${weekNumber} ${monthName}`;

          finalResult = result.recordsets[0].map((record) => {
            return {
              ...record,
              Start_Date: weekName,
            };
          });
        }

        if (input.periodType === "ماهانه") {
          const date = filter.Start_Date[0].split("/");

          const monthName = moment()
            .locale("fa")
            .month(parseInt(date[1]) - 1)
            .format("MMMM");

          finalResult = result.recordsets[0].map((record) => {
            return {
              ...record,
              Start_Date: monthName,
            };
          });
        }

        return {
          periodType: input.periodType,
          /**
           * The day the `DepoCount` snapshot was taken from, and whether it sits
           * outside the selected month.
           *
           * Monthly rows are labelled with the month the user *picked*, but the
           * router falls back to the newest day in the table when that month has
           * not loaded yet — so the label alone would claim data the selected
           * month does not have. The client shows this real date instead.
           */
          snapshotDate: snapshotDate ?? null,
          snapshotOutsideSelection: snapshotIsFallback,
          result:
            finalResult.map((cf) => {
              return {
                ...cf,
                CityName: getEnglishToPersianCity(cf.CityName),
                ServiceName: ServiceNames[cf.ServiceName]
                  ? ServiceNames[cf.ServiceName]
                  : cf.ServiceName,
              };
            }) ?? [],
        };
        // Respond with the fetched data
      } catch (error) {
        console.error("Error fetching data:", error, error.message);
        return error;
      }
    }),
  getInitialFilters: protectedProcedure.query(async ({ ctx, input }) => {
    try {
      // Connect to SQL Server

      const permissions = await getPermission({ ctx });
      const cities = getDepoPermittedCities(permissions);

      const whereClause = generateWhereClause({ CityName: cities });
      const queryCities = `use RAMP_Daily  SELECT DISTINCT CityName FROM depos ${whereClause} ORDER BY CityName ASC
      `;

      const resultOfCities = await mssqlQuery(queryCities);

      // const queryBillTypes = `SELECT DISTINCT BillType FROM RAMP_Daily.dbo.depos`;

      // const resultOfBillTypes = await mssqlQuery(queryBillTypes);

      const result = {
        Cities: resultOfCities.recordsets[0]
          .filter((c) => c.CityName !== "")
          .map((c) => {
            // Keep the canonical English value: `getAll`/`getDepoEstimate`
            // filter on it, and the city filter UI translates to Persian.
            return {
              CityName: c.CityName,
            };
          }),
      };

      return result;
      // Respond with the fetched data
    } catch (error) {
      console.error("Error fetching data:", error.message);
      return error;
    }
  }),
  get30DaysTrack: protectedProcedure
    .input(
      z.object({
        filter: z.object({
          CityName: z.array(z.string()).nullish(),
        }),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        // Connect to SQL Server

        const permissions = await getPermission({ ctx });
        const cities = getDepoPermittedCities(permissions);

        const commonCities = resolveCityFilter(
          expandDepoCityRequest(input.filter.CityName),
          cities,
        );

        const days = getDatesForLastMonth();
        const whereClause = generateWhereClause(
          {
            CityName: commonCities,
            Start_Date: days,
          },
          undefined,
          undefined,
          " ServiceName like N'ثبت%' AND ",
        );
        const queryDaysOfMonth = `SELECT 
        Start_Date, 
        SUM(DepoCount) AS DepoCount, 
        SUM(EntryCount) AS EntryCount, 
        SUM(Capicity) AS Capicity FROM RAMP_Daily.dbo.depos 
        ${whereClause}
        GROUP BY Start_Date ORDER BY Start_Date
        `;

        const resultDays = await mssqlQuery(queryDaysOfMonth);

        // const queryBillTypes = `SELECT DISTINCT BillType FROM RAMP_Daily.dbo.depos`;
        // console.log(queryBillTypes);
        // const resultOfBillTypes = await mssqlQuery(queryBillTypes);

        const result: {
          date: string;
          performance: number;
          tracker: {
            color: TremorColor;
            tooltip: string;
          }[];
        } = {
          date: moment().locale("fa").subtract(1, "months").format("MMMM"),
          tracker: [],
          performance: 0,
        };
        days.forEach((day) => {
          result.tracker.push({
            color: "stone",
            tooltip: day + " | بدون دیتا",
          });
        });
        let performance = 0;
        resultDays.recordsets[0].map((d) => {
          const depoCompleteTime = calculateDepoCompleteTime(d);
          const track = result.tracker.find(
            (a) => a.tooltip.split("|")[0].trim() === d.Start_Date,
          );

          if (depoCompleteTime < 0) {
            track.color = "rose";
          } else if (depoCompleteTime == 0) {
            track.color = "amber";
          } else {
            // if more than zero
            performance += 1;
            track.color = "emerald";
          }

          track.tooltip = d.Start_Date;
        });

        // const percentage = (result.performance / 31) * 100;
        //  result.performance = Math.round(percentage / 10) * 10;
        result.performance = Math.floor(
          (performance /
            result.tracker.filter((a) => a.color !== "stone").length) *
            100,
        );
        return result;
        // Respond with the fetched data
      } catch (error) {
        console.error("Error fetching data:", error.message);
        return error;
      }
    }),
  getDepoEstimate: protectedProcedure
    .input(
      z.object({
        periodType: z
          .string(z.enum(["روزانه", "هفتگی", "ماهانه"]))
          .default("روزانه"),
        filter: z.object({
          ServiceName: z.array(z.string()).nullish(),
          CityName: z.array(z.string()).nullish(),
          BillType: z.array(z.string()).nullish(),
          CaseType: z.array(z.string()).nullish(),
          Start_Date: z.array(z.string()).min(1).max(10),
        }),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        const permissions = await getPermission({ ctx });
        const cities = getDepoPermittedCities(permissions);

        const filter = input.filter;
        const requestedCities = expandDepoCityRequest(filter.CityName);
        const commonCities = resolveCityFilter(requestedCities, cities);
        if (requestedCities?.length && !commonCities.length) {
          return {
            latestDepo: 0,
            depoDate: null,
            prevCapicity: 0,
            entryTotal: 0,
            estimate: 0,
          };
        }
        filter.CityName = commonCities;

        const dates = filter.Start_Date;
        const date = dates.at(-1).split("/");

        const buildEstimateWhereClause = (
          startDateCondition: string,
          customDatesAlreadyApplied = false,
        ) => {
          const conditions = startDateCondition ? [startDateCondition] : [];

          if (filter.CityName?.length) {
            const cityValues = filter.CityName.map((city) => `N'${city}'`).join(", ");
            conditions.push(`CityName IN (${cityValues})`);
          }

          if (filter.ServiceName?.length) {
            const serviceValues = filter.ServiceName
              .map((service) => `N'${service}'`)
              .join(", ");
            conditions.push(`ServiceName IN (${serviceValues})`);
          }

          if (filter.BillType?.length) {
            const billTypeValues = filter.BillType
              .map((billType) => `N'${billType}'`)
              .join(", ");
            conditions.push(`BillType IN (${billTypeValues})`);
          }

          if (filter.CaseType?.length) {
            const caseTypeValues = filter.CaseType
              .map((caseType) => `N'${caseType}'`)
              .join(", ");
            conditions.push(`CaseType IN (${caseTypeValues})`);
          }

          if (!customDatesAlreadyApplied && !startDateCondition) {
            const dateValues = dates.map((d) => `N'${d}'`).join(", ");
            conditions.push(`Start_Date IN (${dateValues})`);
          }

          return `WHERE CityName is not NULL AND ${conditions.join(" AND ")}`;
        };

        const buildFilterOnlyWhereClause = () => {
          const conditions = ["CityName is not NULL"];

          if (filter.CityName?.length) {
            const cityValues = filter.CityName.map((city) => `N'${city}'`).join(", ");
            conditions.push(`CityName IN (${cityValues})`);
          }

          if (filter.ServiceName?.length) {
            const serviceValues = filter.ServiceName
              .map((service) => `N'${service}'`)
              .join(", ");
            conditions.push(`ServiceName IN (${serviceValues})`);
          }

          if (filter.BillType?.length) {
            const billTypeValues = filter.BillType
              .map((billType) => `N'${billType}'`)
              .join(", ");
            conditions.push(`BillType IN (${billTypeValues})`);
          }

          if (filter.CaseType?.length) {
            const caseTypeValues = filter.CaseType
              .map((caseType) => `N'${caseType}'`)
              .join(", ");
            conditions.push(`CaseType IN (${caseTypeValues})`);
          }

          return `WHERE ${conditions.join(" AND ")}`;
        };

        const secondDayOfNextMonth = getSecondOrLaterDayOfNextMonth(
          parseInt(date[0]),
          parseInt(date[1]),
        );

        let depoDate = null;

        let prevCapicity = 1;

        if (input.periodType === "ماهانه") {
          const dateWhere = buildEstimateWhereClause(
            `Start_Date = N'${secondDayOfNextMonth}'`,
            true,
          );
          const fallbackDateWhere = buildFilterOnlyWhereClause();
          const dateResult = await mssqlQuery(`
          USE RAMP_Daily;
          SELECT TOP 1 
            COALESCE(
              (SELECT MAX(Start_Date) FROM depos ${dateWhere}),
              (SELECT MAX(Start_Date) FROM depos ${fallbackDateWhere})
            ) AS LastDate
        `);
          const lastDate = dateResult.recordset[0].LastDate;
          depoDate = lastDate;
          const startDateJalali = moment(dates[0], "jYYYY/jMM/jDD");
          const oneMonthAgoJalali = startDateJalali.subtract(1, "jMonth");
          const prevMonthYear = oneMonthAgoJalali.format("jYYYY");
          const prevMonthMonth = oneMonthAgoJalali.format("jMM");
          const prevMonthLike = `${prevMonthYear}/${prevMonthMonth}/%`;

          const prevMonthCapicityQuery = `
            USE RAMP_Daily;
            SELECT SUM(Capicity) as TotalCapicity
            FROM depos
            ${buildEstimateWhereClause(`Start_Date LIKE N'${prevMonthLike}'`, true)}
          `;
          const result = await mssqlQuery(prevMonthCapicityQuery);
          prevCapicity = result.recordset[0]?.TotalCapicity ?? 1;
        } else if (input.periodType === "هفتگی") {
          const dates = getDatesBetweenTwoDates(
            filter.Start_Date[0],
            filter.Start_Date[1],
          );
          depoDate = dates.at(-2);

          const start = moment(dates[0], "jYYYY/jMM/jDD").subtract(7, "days");
          const end = moment(dates[0], "jYYYY/jMM/jDD").subtract(1, "days");

          const jalaliRange = [];
          for (let d = start.clone(); d.isSameOrBefore(end); d.add(1, "days")) {
            jalaliRange.push(`N'${d.format("jYYYY/jMM/jDD")}'`);
          }

          const weekCapicityQuery = `
            USE RAMP_Daily;
            SELECT SUM(Capicity) as TotalCapicity
            FROM depos
            ${buildEstimateWhereClause(
              `Start_Date IN (${jalaliRange.join(", ")})`,
              true,
            )}
          `;
          const result = await mssqlQuery(weekCapicityQuery);
          prevCapicity = result.recordset[0]?.TotalCapicity ?? 1;
        } else if (input.periodType === "روزانه") {
          depoDate = dates.at(-1);
          const numDays = dates.length;
          const start = moment(dates[0], "jYYYY/jMM/jDD").subtract(
            numDays,
            "days",
          );

          const jalaliRange = [];
          for (let i = 0; i < numDays; i++) {
            jalaliRange.push(
              `N'${start.clone().add(i, "days").format("jYYYY/jMM/jDD")}'`,
            );
          }

          const dailyCapicityQuery = `
            USE RAMP_Daily;
            SELECT SUM(Capicity) as TotalCapicity
            FROM depos
            ${buildEstimateWhereClause(
              `Start_Date IN (${jalaliRange.join(", ")})`,
              true,
            )}
          `;
          const result = await mssqlQuery(dailyCapicityQuery);
          prevCapicity = result.recordset[0]?.TotalCapicity ?? 1;
        }

        // 👇 query latest depo
        const depoQuery = `
          USE RAMP_Daily;
          SELECT SUM(DepoCount) as DepoTotal
          FROM depos
          ${buildEstimateWhereClause(`Start_Date = N'${depoDate}'`, true)}
        `;
        const depoResult = await mssqlQuery(depoQuery);
        const latestDepo = depoResult.recordset[0]?.DepoTotal ?? 0;

        const entryQuery = `
          USE RAMP_Daily;
          SELECT SUM(EntryCount) as EntryTotal
          FROM depos
          ${buildEstimateWhereClause("", false)}
        `;

        const entryResult = await mssqlQuery(entryQuery);
        const entryTotal = entryResult.recordset[0]?.EntryTotal ?? 0;

        const denominator = prevCapicity - entryTotal;
        const estimate =
          !depoDate || !Number.isFinite(denominator) || denominator <= 0
            ? 0
            : latestDepo / denominator;

        return {
          latestDepo,
          depoDate,
          prevCapicity,
          entryTotal,
          estimate,
        };
      } catch (err) {
        console.error("Error calculating depoEstimate:", err);
        return {
          error: true,
          message: err.message,
        };
      }
    }),
});

function generateFilterOnlySelect(filter: string[]) {
  const columns = [];
  filter.map((column) => {
    columns.push(column);
  });

  return columns.length > 0 ? `${columns.join(",")}` : "";
}

// function getWeekOfMonth(input) {
//   input = moment(input, "YYYY/MM/DD").locale("fa");
//   const dayOfInput = input.clone().day(); // Saunday is 0 and Saturday is 6
//   if (dayOfInput != 6) return input.clone().day();
//   const diffToNextWeek = 7 - dayOfInput;
//   const nextWeekStartDate = input.date() + diffToNextWeek;
//   const weekNumber = Math.ceil(nextWeekStartDate / 7);
//   return weekNumberText[weekNumber];
// }
