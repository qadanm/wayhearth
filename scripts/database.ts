export type Value = string;
export type Sql = { rows<T = Record<string, unknown>>(statement: string, params?: Value[]): Promise<T[]> };
