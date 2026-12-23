// One polite query at a time against NYC Open Data, which publishes under no restriction on
// use: https://opendata.cityofnewyork.us/overview/
const HOST = "https://data.cityofnewyork.us/resource/";

/** Run a SoQL query and return its CSV. Keys are SoQL clauses without the dollar sign. */
export async function query(dataset, clauses) {
  const url = new URL(HOST + dataset + ".csv");
  for (const [key, value] of Object.entries(clauses)) url.searchParams.set("$" + key, String(value));
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(240_000) });
      if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 200)}`);
      return await response.text();
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
}
