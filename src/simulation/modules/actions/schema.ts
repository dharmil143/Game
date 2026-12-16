import { z } from "zod";
import { PARAMS } from "../../config/parameters.js";
import { PolicyAreaSchema } from "../../config/schema.js";

const budgetChange = z.number().min(-PARAMS.actions.maxBudgetChange).max(PARAMS.actions.maxBudgetChange);
const partyId = z.string().min(1);

/** Runtime shape of an action. Mirrors the `Action` type in model/types.ts. */
export const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setPriority"), partyId, jurisdictionId: z.string().min(1), area: PolicyAreaSchema }),
  z.object({
    type: z.literal("adjustBudget"),
    partyId,
    jurisdictionId: z.string().min(1),
    spendingChange: budgetChange,
    taxChange: budgetChange,
  }),
  z.object({ type: z.literal("campaign"), partyId, stateId: z.string().min(1), amount: z.number().positive().max(1e9) }),
  z.object({ type: z.literal("fundraise"), partyId }),
]);
