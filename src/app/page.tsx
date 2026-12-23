import { readFile } from "node:fs/promises";
import path from "node:path";

import Method from "@/components/Method.tsx";
import Queueglass from "@/components/Queueglass.tsx";
import { example } from "@/engine/example.ts";

// The page is static. The example line is inferred, studied and tested while it builds, so
// the first screen arrives with its answer already in it.
const read = (file: string) => readFile(path.join(process.cwd(), "data", file), "utf8");

export default async function Home() {
  const { about, understood, built } = await example(read);
  const [calibration, benchmark] = await Promise.all([read("calibration.json"), read("benchmark-311.json")]);
  return (
    <Queueglass example={understood} about={about} built={built}>
      <Method calibration={JSON.parse(calibration)} benchmark={JSON.parse(benchmark)} />
    </Queueglass>
  );
}
