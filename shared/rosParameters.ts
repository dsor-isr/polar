export type RosDoubleParameter = { name: string; value: { type: 3; double_value: number } };
export type RosServiceArgs = Record<string, string | number | boolean | string[] | number[] | RosDoubleParameter[]>;
