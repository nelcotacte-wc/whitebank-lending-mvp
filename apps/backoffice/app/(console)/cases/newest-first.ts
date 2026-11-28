/** Newest first, whatever order the API used. Sorts a copy; the rows it is given are left as they are. */
export function newestFirst<Row extends { readonly createdAt: string }>(rows: readonly Row[]): readonly Row[] {
  return [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
