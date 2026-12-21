/** Public API of the simulation engine. Frontends and scripts import from here only. */
export * from "./model/types.js";
export * from "./selectors.js";
export { getScenario, PARAMS, POWERS, canActOn } from "./config/index.js";
export type { ScenarioConfig } from "./config/index.js";
export { initializeWorld, type InitOptions, type PlayerChoice } from "./modules/world/initialize.js";
export { NewPartySchema, NEW_PARTY, foundingStart, type NewPartyInput } from "./modules/parties/createParty.js";
export { FOUNDING_STRATEGIES, type FoundingStrategy } from "./config/parameters.js";
export { expansionProspect, expansionTargets, expansionProblem, nationalProblem, nationalStrain, branchCost, type ExpansionProspect } from "./modules/parties/expansion.js";
export { appointmentProblem, droppedCost } from "./modules/government/reshuffle.js";
export { withdrawalProblem, withdrawalCost } from "./modules/parliament/withdrawal.js";
export { findDemand, termsWithDemand, answerProblem as demandAnswerProblem } from "./modules/coalition/demands.js";
export { campaignFit, campaignReach, type CampaignFitParts } from "./modules/opinion/update.js";
export { groupAppeal, groupChoice } from "./modules/opinion/appeal.js";
export { outsideShare } from "./modules/parties/expansion.js";
export { breakawayName, breakawayProblem, leavers, lineDistance, splitRisk, splitShares } from "./modules/parties/splits.js";
export { absorberOf, answerMergerProblem, assessMerger, findMergerOffer, mergerProblem, partyStrength } from "./modules/parties/mergers.js";
export { formationUnderway, sideIn } from "./modules/parties/system.js";
export { ActionSchema } from "./modules/actions/schema.js";
export { validateActions, validateQueue } from "./modules/actions/validate.js";
export { decideForParty } from "./modules/npc/decide.js";
export { ideologyDistance } from "./core/ideology.js";
export { draftTerms, validateTerms, responsibilities, allowedPriorities, ministerPool, headIdFor, portfolioCount, quartersUntilElection, MAX_BUDGET_COMMITMENT, MAX_DURATION, MAX_PRIORITIES as MAX_AGREEMENT_PRIORITIES } from "./modules/coalition/agreement.js";
export {
  assessTerms, assessAll, applyDemand, counterProposal, disproportion, readAssessment, startNegotiation, responses, acceptCounter, endNegotiation,
  type Assessment, type Demand, type NegotiationSession, type Reading,
} from "./modules/coalition/negotiation.js";
export { advisersAnswer, bestProposal, investitureVote, investitureThreshold, toleranceStance, confidenceSeats } from "./modules/coalition/formation.js";
export { responsibleMinister, billStance, billMerit, createBill, createBudgetBill, createRepealBill, amendedBill, packageEffects, packageStance, packageDirection } from "./modules/parliament/bills.js";
export { supplyStance } from "./modules/parliament/legislation.js";
export { conductVote, rebelsIn } from "./modules/parliament/voting.js";
export { noConfidenceStance } from "./modules/parliament/motions.js";
export { skill, spokesperson, areaPerformance, questionImpact, scrutinyImpact, deficitRatio, bestQuestionArea, expectedQuestions, fiscalPerformance } from "./modules/parliament/opposition.js";
export { BILL_TEMPLATES, billTemplate, OPPOSING_ACTS, opposedTemplates } from "./config/bills.js";
export { portfoliosFor, portfolioForArea, PORTFOLIO_AREAS, departmentsFor, taxesFor, canFund, canLevy } from "./config/powers.js";
export {
  budgetOf, taxBase, taxRate, revenueByTax, revenueRatio, totalSpendingRatio, consolidatedSpending, fiscalImpact,
  spendingChangePp, revenueChangePp, departmentSpendingIn, total,
} from "./modules/economy/fiscal.js";
export { outputGap, nationalOutputGap, targetPolicyRate } from "./modules/economy/update.js";
export { serviceFunding, serviceEfficiency, nationalService, serviceDisparity, AREA_TO_SERVICE } from "./modules/services/update.js";
export { policyStage, policyStrength, policyImpulse, inForceIn, isLive, liveAct, serviceQualityIn } from "./modules/policies/effects.js";
export { implementationCapacity, reformsUnderway, stretchedRamp, type Capacity } from "./modules/policies/implementation.js";
export { budgetQuarterNext, packageProblem, repealableActs, repealProblem } from "./modules/parliament/statute.js";
export { EVENT_DEFINITIONS, RESPONSES, eventDefinition, type EventDefinition, type ResponseDefinition } from "./config/events.js";
export {
  committedMitigation, crisisImpulse, crisisMoveImpact, crisisMoveProblem, crisisGroupResponses, crisisServicePressure, crisisStrain,
  definitionOf, effectiveSeverity, federalVerdict, findCrisis, isRunning, mitigation, relevance, requestedAssistance, responseProblem,
  responseSpending, severityLabel, spendingMitigation, verdict,
} from "./modules/events/crises.js";
export { blocked, chanceOf, crisesByJurisdiction, placesFor, pressureAt, pressureOf, readMetric, unresolved } from "./modules/events/triggers.js";
export { emergencyGrants } from "./modules/events/grants.js";
export { targetedGrants } from "./modules/federal-state/grants.js";
export { transferShares } from "./modules/federal-state/transfers.js";
export {
  PROGRAMME_AREAS, answerProblem, commitment, findProgramme, isRunningProgramme, programmeGrants, programmeStance, proposeProblem,
} from "./modules/federal-state/programmes.js";
export { challengeApprovalEffects, challengeImpact, challengeProblem, grievance, relationsBase } from "./modules/federal-state/relations.js";
export { intergovernmentalDecisions } from "./modules/federal-state/npc.js";
export { fundsInState, organizationFactor, statePriorities } from "./modules/parties/branches.js";
export { stateReputation, partyReach } from "./modules/parties/organization.js";
export {
  factionInfluence, leaderSupport, leadershipApproval, partyUnity, priorityMatch, wantedPriority, concessionEffects, concessionProblem, consultedRecently, leaderFaction,
} from "./modules/parties/factions.js";
export {
  contenders, contestShares, decideContest, backing, challengeLeaderProblem, endorseProblem, resignProblem, likelyChallenger, sinceLeadershipChange, grievanceOf,
} from "./modules/parties/leadership.js";
export { slateOutcome, selectionProblem, hasSlate, candidateShifts, primaryCost, type SlateOutcome } from "./modules/parties/candidates.js";
export { donationsFor, fundraisingYield, campaignRoom, campaignSpent, emptyLedger, ledgerIncome, ledgerSpending } from "./modules/parties/finance.js";
export {
  baseShare,
  courtEffects,
  courtOutcome,
  courtedRecently,
  courtProblem,
  endorsementChoice,
  endorsementOpen,
  endorsementShift,
  endorsementsIn,
  interestGrievance,
  initialInterests,
  interestDonationsFor,
  interestGifts,
  standingTarget,
  type CourtEffects,
  type CourtOutcome,
} from "./modules/interests/interests.js";
export { agreementStake, billInterests, billStake, interestAffinity, lobby, standingOf, tradeDepth } from "./modules/interests/stakes.js";
export { INTERESTS, INTEREST_IDS, interestDefinition, type InterestDefinition } from "./config/interests.js";
export { organizeCost, organizeProblem, appointProblem } from "./modules/parties/organizing.js";
export { volunteers } from "./modules/parties/branches.js";
export { roleMap, rolesOf, roleLabel, careerOf, currentAge, eligibleFor, poolOf, isActive, type Role, type RoleKind } from "./modules/politicians/careers.js";
export { effectiveDiscipline } from "./modules/parliament/voting.js";
export { messageFactor, persuadable } from "./modules/opinion/update.js";
export { factionResistance } from "./modules/coalition/negotiation.js";
export { internalDecisions, selectionValue } from "./modules/npc/party.js";
export { actionCost, actionJurisdiction, actionLimit } from "./modules/actions/validate.js";
export { crisisDecisions } from "./modules/events/npc.js";
export { mediaProfile, newsOf, politicalReport, recentNews, type MediaProfile, type NewsItem } from "./modules/events/news.js";
export { dhondt } from "./modules/elections/apportionment.js";
export { processTurn, processTurns, npcActions, humanParties, PHASES, type TurnResult, type TurnOptions } from "./turn/processTurn.js";
export { checkInvariants } from "./invariants.js";
export { serializeGame, deserializeGame, SaveError, type SaveErrorCode } from "./persistence/save.js";
export { turnToDate } from "./core/calendar.js";
export { streamFor } from "./core/rng.js";
export {
  pairKey, relationOf, foreignIds, allCountryIds, countryConfig, countryName, isDemocratic, profileOf, strategicAlignment, disagreement,
  sameNeighbourhood, tradeIntensity, activeAgreements, agreementBetween, pendingBetween, sanctioning, sanctionsBetween, recalled, membersOf as organisationMembers,
  isMember as isOrganisationMember, sharedOrganisations, inTradeBloc, activeDispute, activeConflict, atWar, nationalExports, nationalImports, tradeFlows,
  customsPreference, aidPaid, duesPaid, foreignAffairsPerformance, aidRoom, type CountryProfile, type TradeFlow,
} from "./modules/international/world.js";
export {
  foreignRelationsBase, assessAgreement, agreementVerdicts, agreementAccepted, ratificationStance, ratificationVote,
  draftAgreement, actProblem, foreignPolicyChoice, actOf, actionOf, type AgreementDraft, type AgreementAssessment, type ForeignAct,
} from "./modules/international/diplomacy.js";
export { commodityPremium, worldImpulse, importAccessGrowth, worldInflation } from "./modules/international/economy.js";
export { termOf } from "./modules/international/politics.js";
export { foreignActionProblem, foreignDecisions } from "./modules/international/actions.js";
export { issueMatch, issuesIn, positionsIn, brandOf, policyShares, currentPolicyShares, appealShift, appealBaseline, predictedGain, anchorsWithNewParty } from "./modules/opinion/appeal.js";
export { positionProblem, positionOutcome, candidateMoves, positionValue, flipCost, factionReaction, movedIdeology, emphasisedPriorities, MAX_PRIORITIES, type PositionMove, type PositionOutcome } from "./modules/parties/positioning.js";
export { CREDIT_RATINGS, confidenceTarget, creditRating, federalMarketRate, nextRating, panicPremium, rolloverRate, type CreditRating } from "./modules/economy/markets.js";
export { campaignOver, isMinorParty, legacyOf, objectivesOf, openingFederalSeats, ratingFor, type Legacy, type Objective } from "./modules/goals/goals.js";
export { inequalityIndex } from "./modules/demographics/inequality.js";
export { migrationPolicy, netMigration } from "./modules/demographics/update.js";
export { primaryDeficitToGdp } from "./modules/economy/markets.js";
export { lean, temperamentLabel, temperamentOf, type Temperament } from "./modules/npc/strategy.js";
export { portfolioCredit } from "./modules/opinion/update.js";
export { availableActions, type ActionOption, type ActionCategory, type AmountRange, type ActionChoice } from "./modules/actions/catalogue.js";
export { suggestedMoves, isInstanceOf, type Suggestion } from "./modules/actions/suggest.js";
export {
  predictAction,
  type ActionPrediction,
  type EffectMeasure,
  type PredictedEffect,
  type PredictedVerdict,
  type PredictedVote,
  type PredictionCertainty,
} from "./modules/actions/predict.js";
export { spendingChangeBounds, taxChangeBounds, spendingRatioBounds, revenueRatioBounds, type Bounds } from "./modules/actions/validate.js";
export { visitSupport } from "./modules/parties/branches.js";
export { regimeMood } from "./modules/parties/factions.js";
export { campaignShift, priorityApproval } from "./modules/opinion/update.js";
export { impactEffects } from "./modules/parliament/opposition.js";
export { motionVote } from "./modules/parliament/motions.js";
export { billVote } from "./modules/parliament/legislation.js";
export { actImpact, aidLimit, type ActImpact } from "./modules/international/diplomacy.js";
export { draftProgramme } from "./modules/federal-state/programmes.js";
export { defaultStandingOrders, plannedCampaigns, plannedQuestions, standingActions, standingOrdersProblem, campaignUrgency } from "./modules/parties/standing.js";
export { challengerShift, establishedIn } from "./modules/opinion/challengers.js";
