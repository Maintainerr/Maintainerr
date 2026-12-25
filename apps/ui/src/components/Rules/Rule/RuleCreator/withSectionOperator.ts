import type { IRule } from './index'

/**
 * The first rule of a section holds the operator that joins the section to the
 * one before it. When that rule is left out, the next one takes it over.
 */
export const withSectionOperator = (
  rules: IRule[],
  operator: string | null | undefined,
): IRule[] =>
  rules.map((rule, index) =>
    index === 0 && operator !== undefined ? { ...rule, operator } : rule,
  )
