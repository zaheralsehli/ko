import { supabaseRest } from "@/lib/supabase-rest";

export async function rows<T>(query: string) {
  const pageSize = 500;
  const all: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const response = await supabaseRest(`${query}&limit=${pageSize}&offset=${offset}`);
    if (!response.ok) throw new Error("Finance data is unavailable.");
    const page = await response.json() as T[];
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}
