import { z } from "zod";
import { PARAMS } from "../../config/parameters.js";
import { DepartmentSchema, PolicyAreaSchema } from "../../config/schema.js";
import { AGREEMENT_KINDS, CRISIS_MOVES, FEDERAL_TAXES, INITIATIVE_KINDS, OFFICIAL_POSTS, RESPONSE_IDS, SELECTION_APPROACHES, STATE_TAXES } from "../../model/types.js";

const budgetChange = z.number().min(-PARAMS.actions.maxBudgetChange).max(PARAMS.actions.maxBudgetChange);
const taxChange = z.number().min(-PARAMS.actions.maxTaxChange).max(PARAMS.actions.maxTaxChange);
const TaxSchema = z.enum([...FEDERAL_TAXES, ...STATE_TAXES]);
const partyId = z.string().min(1);
const jurisdictionId = z.string().min(1);
const money = z.number().positive().max(1e9);
/** Government money (aid pledges, $ a year): bounded by the validator's own limit, a share of GDP; this only rejects nonsense. */
const publicMoney = z.number().positive().max(1e13);

export const AgreementTermsSchema = z.object({
  jurisdictionId,
  formateurId: partyId,
  headPartyId: partyId,
  governingPartyIds: z.array(partyId).min(1),
  supportPartyIds: z.array(partyId),
  portfolios: z.record(z.string(), partyId),
  priorities: z.array(PolicyAreaSchema),
  budget: z.object({ spendingChange: z.number(), taxChange: z.number() }),
  supportConcessions: z.record(z.string(), PolicyAreaSchema),
  durationQuarters: z.number().int(),
});

const WhipTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("bill"), billId: z.string() }),
  z.object({ kind: z.literal("motion"), motionId: z.string() }),
  z.object({ kind: z.literal("investiture"), jurisdictionId }),
  z.object({ kind: z.literal("agreement"), agreementId: z.string() }),
]);

/** Runtime shape of an action. Mirrors the `Action` type in model/types.ts. */
export const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setPriority"), partyId, jurisdictionId, area: PolicyAreaSchema }),
  z.object({ type: z.literal("adjustBudget"), partyId, jurisdictionId, spendingChange: budgetChange, taxChange: budgetChange }),
  z.object({ type: z.literal("adjustSpending"), partyId, jurisdictionId, department: DepartmentSchema, change: budgetChange }),
  z.object({ type: z.literal("adjustTax"), partyId, jurisdictionId, tax: TaxSchema, change: taxChange }),
  z.object({ type: z.literal("campaign"), partyId, stateId: z.string().min(1), amount: money, standing: z.literal(true).optional(),
    focus: z.object({ area: PolicyAreaSchema.nullable(), groupId: z.string().min(1).nullable() }).optional() }),
  z.object({ type: z.literal("fundraise"), partyId }),
  z.object({ type: z.literal("proposeGovernment"), partyId, terms: AgreementTermsSchema }),
  z.object({ type: z.literal("respondToOffer"), partyId, agreementId: z.string(), accept: z.boolean() }),
  z.object({ type: z.literal("withdrawFromGovernment"), partyId, jurisdictionId }),
  z.object({ type: z.literal("renegotiate"), partyId, terms: AgreementTermsSchema }),
  z.object({ type: z.literal("introduceBill"), partyId, jurisdictionId, templateId: z.string() }),
  z.object({ type: z.literal("introduceRepeal"), partyId, jurisdictionId, policyId: z.string() }),
  z.object({
    type: z.literal("setBudgetPackage"), partyId, jurisdictionId,
    package: z.object({ spendingChange: budgetChange, taxChange: budgetChange, focus: DepartmentSchema.nullable() }),
  }),
  z.object({ type: z.literal("proposeAmendment"), partyId, billId: z.string(), kind: z.enum(["scaleDown", "expand", "delay"]) }),
  z.object({ type: z.literal("setWhip"), partyId, target: WhipTargetSchema, choice: z.enum(["yes", "no", "abstain"]) }),
  z.object({
    type: z.literal("tableMotion"), partyId, jurisdictionId,
    kind: z.enum(["noConfidence", "confidence", "opposition", "inquiry"]), area: PolicyAreaSchema.nullable(),
  }),
  z.object({ type: z.literal("askQuestion"), partyId, jurisdictionId, area: PolicyAreaSchema, standing: z.literal(true).optional() }),
  z.object({ type: z.literal("scrutinizeSpending"), partyId, jurisdictionId }),
  z.object({ type: z.literal("criticismCampaign"), partyId, jurisdictionId, area: PolicyAreaSchema, amount: money }),
  z.object({ type: z.literal("appointShadowCabinet"), partyId, jurisdictionId, appointments: z.record(z.string(), z.string()).nullable() }),
  z.object({ type: z.literal("challengeLeader"), partyId, candidateId: z.string() }),
  z.object({ type: z.literal("endorseCandidate"), partyId, candidateId: z.string() }),
  z.object({ type: z.literal("resignLeader"), partyId }),
  z.object({ type: z.literal("negotiateFaction"), partyId, factionId: z.string(), concession: z.enum(["priority", "consult"]) }),
  z.object({ type: z.literal("courtInterest"), partyId, interestId: z.string().min(1) }),
  z.object({ type: z.literal("setDiscipline"), partyId, regime: z.enum(["free", "normal", "strict"]) }),
  z.object({
    type: z.literal("setStandingOrders"), partyId,
    orders: z.object({
      campaign: z.object({ share: z.number().min(0).max(1), reserve: z.number().min(0).max(1e9), stateIds: z.array(z.string().min(1)).nullable(), branches: z.boolean() }).nullable(),
      questions: z.boolean(),
    }),
  }),
  z.object({ type: z.literal("reposition"), partyId, axis: z.enum(["economic", "social"]), direction: z.union([z.literal(1), z.literal(-1)]) }),
  z.object({ type: z.literal("emphasise"), partyId, area: PolicyAreaSchema }),
  z.object({ type: z.literal("appointOfficial"), partyId, post: z.enum([...OFFICIAL_POSTS, "deputy"]), politicianId: z.string() }),
  z.object({ type: z.literal("selectCandidates"), partyId, jurisdictionId, approach: z.enum(SELECTION_APPROACHES) }),
  z.object({ type: z.literal("organize"), partyId, stateId: z.string().min(1), kind: z.enum(INITIATIVE_KINDS), amount: money }),
  z.object({ type: z.literal("establishBranch"), partyId, stateId: z.string().min(1) }),
  z.object({ type: z.literal("goNational"), partyId }),
  z.object({ type: z.literal("leadBreakaway"), partyId, factionId: z.string().min(1), name: z.string().trim().min(3).max(60), shortName: z.string().trim().min(2).max(8) }),
  z.object({ type: z.literal("proposeMerger"), partyId, targetId: z.string().min(1) }),
  z.object({ type: z.literal("answerMerger"), partyId, offerId: z.string().min(1), accept: z.boolean() }),
  z.object({ type: z.literal("withdrawBill"), partyId, billId: z.string().min(1) }),
  z.object({ type: z.literal("appointMinister"), partyId, jurisdictionId, portfolio: z.string().min(1), politicianId: z.string().min(1) }),
  z.object({ type: z.literal("answerDemand"), partyId, jurisdictionId, demandId: z.string().min(1), accept: z.boolean() }),
  z.object({ type: z.literal("respondToCrisis"), partyId, crisisId: z.string(), response: z.enum(RESPONSE_IDS) }),
  z.object({ type: z.literal("crisisOpposition"), partyId, crisisId: z.string(), move: z.enum(CRISIS_MOVES) }),
  z.object({ type: z.literal("proposeProgramme"), partyId, department: DepartmentSchema, grant: z.number().positive().max(5) }),
  z.object({ type: z.literal("answerProgramme"), partyId, programmeId: z.string(), stateId: z.string().min(1), accept: z.boolean() }),
  z.object({ type: z.literal("challengeFederal"), partyId, stateId: z.string().min(1), policyId: z.string().nullable() }),
  z.object({ type: z.literal("proposeAgreement"), partyId, kind: z.enum(AGREEMENT_KINDS), counterpartId: z.string().min(1), depth: z.number().min(0).max(1) }),
  z.object({ type: z.literal("answerAgreement"), partyId, agreementId: z.string(), accept: z.boolean() }),
  z.object({ type: z.literal("withdrawAgreement"), partyId, agreementId: z.string() }),
  z.object({ type: z.literal("sanctions"), partyId, countryId: z.string().min(1), impose: z.boolean() }),
  z.object({ type: z.literal("ambassador"), partyId, countryId: z.string().min(1), recall: z.boolean() }),
  z.object({ type: z.literal("diplomaticTalks"), partyId, countryId: z.string().min(1) }),
  z.object({ type: z.literal("humanitarianAid"), partyId, countryId: z.string().min(1), amount: publicMoney }),
]);
