<!-- SPDX-License-Identifier: Apache-2.0 -->

# Public holidays

The data behind the Dates tool ([tools.md](tools.md)): the days off of 247 countries and regions and
of their states, China's make-up working days and each country's weekend.

## The files

- `packages/tools-core/src/holidays/data/<code>.json`, one a country or region (ISO code), its
  states in it: 2 MB in all, 560 KB compressed, 2 KB the usual one, 19 KB the largest (Malaysia).
  The page loads the one that is chosen, from our own origin; none is in a first load.
- `@gladoffice/tools-core/holidays` reads them: `holidayCalendar(file, state)` gives the days off of
  a year, the weekend on a date and the weekend days that are worked. The types there describe the
  format. `tools/holidays.mjs` writes the files; never edit them by hand.
- Where python-holidays differs from a government's list, the correction is in the tables `DAYS` and
  `WEEKENDS` of `tools/holidays.mjs`, each with its page. The script stops when the source has been
  put right: then delete the entry.
- The weekend is the days government offices are closed: in Hong Kong Saturday and Sunday, though
  its general holidays count Sunday only. Not settled for want of an official page: Niger, Tokelau,
  Afghanistan and Iran keep the source's.
- A holiday has its name in English, in Simplified and Traditional Chinese and in the country's own
  language. An interface in another language shows the local name with the English one beside it.
- Only days off are in: no observances, half days or bank-only days.
- Each file says for which years it holds (`years`), where it is not complete in all of them
  (`complete`), and up to which year a government has announced its days off (`announced`, Mainland
  China). A date after `asOf` that hangs on the sighting of the moon or a yearly almanac is
  approximate.
- Names of countries and regions never come from the files: [i18n.md](i18n.md), Names of countries
  and regions. A holiday keeps its official name ("Hong Kong S.A.R. Establishment Day").

## Once a year

China's State Council announces the next year's days off about the beginning of November. Then, and
before a release when python-holidays has corrections:

1. In AHCal, add the notice's address to `CN_NOTICES` in `apps/web/scripts/holidays/fetch_sources.py`,
   run `fetch_sources.py cn`, then `update.py --bump <newest python-holidays> --as-of <today>`. It
   stops when python-holidays and the notice differ, or a new state has no name.
   `--missing-zh <file>` of `generate.py` lists new holidays without a Chinese name.
2. Here: `node tools/holidays.mjs <AHCal's folder>/apps/web`.
3. Add the year to `follow the notice of the State Council` in
   `packages/tools-core/tests/holidays/holidays.test.ts`, its breaks and worked days copied from the
   notice, and run the tests.
4. Compare the new year with the official lists of the countries with the most users: those of Spain
   (BOE, October), India (DoPT) and Victoria (the AFL's Friday) differ from the source most often.
5. Set the versions and the day in NOTICE.md, ASSET-MODIFICATIONS.md and `tools/gen-web-notices.mjs`.

## Acceptance

`packages/tools-core/tests/holidays/holidays.test.ts`: `are of regions Intl can name, each with its
holidays in its years`, `follow the notice of the State Council for 2026 day by day`, `agree with
the official lists of other governments`, `follow the official list where the source is wrong`, `give a state its own holidays and leave out those it has
not`, `know a weekend that changed`, `mark the days by the moon after the data was made as
approximate`, `call Macau so, and no region by another name than the list`.
