import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ContractDetail, ContractSummary, Metrics, Rubric } from "./types";

// Read at build time (pages are statically generated), so public/data never has to ship in a serverless bundle.
const DATA_DIR = path.join(process.cwd(), "public", "data");

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(path.join(DATA_DIR, file), "utf8")) as T;
}

export const getContracts = () => readJson<ContractSummary[]>("contracts.json");
export const getContract = (id: string) => readJson<ContractDetail>(path.join("contracts", `${id}.json`));
export const getMetrics = () => readJson<Metrics>("metrics.json");
export const getRubric = () => readJson<Rubric>("rubric.json");
export const getCategories = () => readJson<string[]>("categories.json");
