/**
 * Coefficients of the simulation's equations. The equations themselves live in
 * the modules (see docs/ARCHITECTURE.md for the full list); tuning the game
 * means changing numbers here, not logic.
 */
export const PARAMS = {
  economy: {
    /** Potential real growth, annual %. */
    trendGrowth: 2.4,
    /** Share of last quarter's deviation from trend that persists. */
    growthPersistence: 0.3,
    /** Central bank inflation target, %. */
    inflationTarget: 3.0,
    /** National non-accelerating-inflation unemployment rate, %. */
    nairu: 6.5,
    /** Real neutral interest rate, %. */
    neutralRealRate: 1.5,
    /** Weight of the previous policy rate (interest-rate smoothing). */
    rateSmoothing: 0.7,
    /** Growth effect of +1pp of GDP programme spending (fiscal multiplier). */
    spendingMultiplier: 0.6,
    /** Growth effect of +1pp of GDP revenue (negative). */
    taxMultiplier: 0.4,
    /** Growth drag per point the real policy rate exceeds neutral. */
    monetaryDrag: 0.25,
    /** Debt ratio above which debt drags on growth, and the drag per 10pp above it. */
    debtDragThreshold: 0.9,
    debtDragPer10pp: 0.15,
    /** Okun coefficient: Δunemployment per pp of growth above trend (annual). */
    okun: 0.4,
    /** Quarterly pull of unemployment towards its natural rate. */
    unemploymentReversion: 0.05,
    /** Quarterly pull of inflation towards the target (anchored expectations). */
    inflationAnchoring: 0.15,
    /** Phillips-curve slope: Δinflation per pp of unemployment below the NAIRU. */
    phillips: 0.12,
    /** Inflation effect of a 1pp/yr growth boost from fiscal policy. */
    fiscalInflation: 0.08,
    growthShockSd: 0.6,
    stateGrowthShockSd: 0.4,
    inflationShockSd: 0.2,
    /** Annual population growth, %. */
    populationGrowth: 0.8,
    /** Quarterly adjustment of the average interest rate on debt towards market rates. */
    debtRateAdjustment: 0.05,
    /** Bond risk premium per 10pp of debt-to-GDP above 60 %. */
    riskPremiumPer10pp: 0.3,
    /** Extra rate states pay over the federation, %. */
    stateRatePremium: 0.5,
    /** Strength of equalisation in federal transfers (0 = per capita, 1 = fully by need). */
    equalisation: 0.5,
  },
  opinion: {
    /** Approval points per pp of growth above trend. */
    growthEffect: 0.9,
    /** Approval points per pp rise in unemployment over the quarter (negative). */
    unemploymentEffect: 2.0,
    /** Approval points per pp of inflation above the tolerance (negative). */
    inflationEffect: 0.5,
    inflationTolerance: 4.0,
    /** Quarterly pull of approval towards its resting level. */
    approvalReversion: 0.08,
    approvalRestingLevel: 45,
    /** Incumbency fatigue, approval points lost per quarter. */
    fatigue: 0.3,
    /** Approval points per unit of salience of the government's priority. */
    priorityEffect: 2.0,
    /** Approval points per index point of change in public-service indicators. */
    indicatorEffect: 0.3,
    approvalNoiseSd: 1.0,
    /** Most approval parliamentary events can move in one quarter (soft cap). */
    parliamentaryCap: 2,
    /** New governments start with this approval bonus. */
    honeymoon: 5,
    /** Log-odds change of a governing party per approval point change (lead / partner). */
    leadPartyCoupling: 0.012,
    partnerCoupling: 0.006,
    /** Same for state governments. */
    stateLeadCoupling: 0.01,
    statePartnerCoupling: 0.005,
    /** Log-odds gained from campaigning: coefficient × sqrt(dollars per resident). */
    campaignEffect: 0.12,
    /** Quarterly pull of support towards the baseline, in log-odds. */
    supportReversion: 0.04,
    /** Log-odds per quarter from credibility: credibilityEffect × (credibility − 50) / 50. */
    credibilityEffect: 0.02,
    supportNoiseSd: 0.03,
    /** Election-day polling error, log-odds standard deviation. */
    electionNoiseSd: 0.04,
  },
  indicators: {
    /** Index points per quarter gained in the area the government prioritises. */
    priorityGain: 0.4,
    /** Index points per quarter per pp of GDP of spending above the initial level. */
    spendingGain: 0.5,
    /** Quarterly decay of indices towards 50. */
    reversion: 0.01,
  },
  parties: {
    /** Quarterly dues per member, $. */
    duesPerMember: 6,
    /** Quarterly public funding per pp of national (or home-state) vote share, $. */
    publicFundingPerPoint: 55_000,
    /** Quarterly running cost, $: fixed plus per legislative seat held. */
    baseCost: 100_000,
    costPerSeat: 3_000,
    /** Fundraising yield, $: fixed plus per member. */
    fundraiseBase: 400_000,
    fundraisePerMember: 8,
    /** Membership change per pp change in national support (fraction of members). */
    memberElasticity: 0.02,
    /** Faction satisfaction: quarterly reversion to 60, bonus while governing. */
    factionReversion: 0.1,
    factionGoverningBonus: 1,
    /** Credibility (0..100): quarterly reversion towards its resting level, as the public's memory fades. */
    credibilityReversion: 0.1,
    restingCredibility: 50,
  },
  coalition: {
    /** Partners further than this from the formateur (ideology distance) refuse. */
    maxPartnerDistance: 0.95,
    /** Maximum ideological spread within a coalition. */
    maxSpread: 1.15,
    /** Two parties with relations at or below this will not govern together. */
    vetoRelation: -50,
    /** Scoring weights (lower score is better). */
    spreadWeight: 1.0,
    partyCountWeight: 0.25,
    surplusWeight: 0.5,
    relationWeight: 0.3,
  },
  parliament: {
    /** A bill's policy term: supportThreshold − ideological distance. */
    policyBase: 0.6,
    manifestoBonus: 0.25,
    /** Governing parties back government bills (coalition discipline). */
    governmentBillBonus: 0.5,
    agreementPriorityBonus: 0.25,
    /** Penalty when a bill runs against the coalition's budget commitment. */
    budgetCommitmentPenalty: 0.4,
    supportPartyBonus: 0.2,
    supplyBonus: 0.8,
    /** Opposition scepticism of government bills. */
    oppositionPenalty: 0.25,
    sponsorBonus: 1.0,
    /** Weight of the bill's popularity among the party's own voters. */
    electoralWeight: 0.5,
    /** A party whips yes above +threshold, no below −threshold, abstains between. */
    whipThreshold: 0.08,
    /** Rebels = seats × faction strength × (1 − discipline) × min(1, |faction view| × dissentScale) × mood. */
    dissentScale: 2,
    /** Quarters from introduction to implementation, by default. */
    implementationLag: 2,
    amendmentDelay: 3,
    /** Credibility lost per 10 % of a party's MPs rebelling. */
    rebellionCredibilityCost: 2,
    /** Log-odds shift per unit of (bill popularity × salience × net yes share) for a party's vote. */
    voteConsequence: 0.6,
  },
  confidence: {
    /** Quarters of formation without a government before a snap election. */
    maxFormationRounds: 3,
    /** No snap election when a regular election is this close (quarters). */
    snapElectionMinGap: 2,
    /** Investiture: yes when acceptability > yesAbove, abstain when > abstainAbove. */
    investitureYesAbove: 0.35,
    investitureAbstainAbove: 0.0,
    /** No-confidence: an opposition party votes yes when its appetite exceeds this. */
    noConfidenceThreshold: 0.1,
  },
  stability: {
    restingSatisfaction: 60,
    reversion: 0.08,
    /** Satisfaction lost per quarter per unit of ideological distance beyond 0.3 from the government centre. */
    compatibilityCost: 8,
    /** Satisfaction per enacted bill in the partner's own manifesto areas / per bill it opposed. */
    deliveryGain: 2,
    disagreementCost: 5,
    /** Satisfaction per quarter per pp the partner polls above (below) its last election result. */
    pollSensitivity: 2.5,
    /** Satisfaction per approval point above 45. */
    approvalSensitivity: 0.1,
    /** Satisfaction per 100 points of relations with the lead party. */
    relationSensitivity: 1,
    /** NPC junior partners walk out below this; support parties below supportWithdrawal. */
    partnerWithdrawal: 25,
    supportWithdrawal: 20,
    /** The lead party tries renegotiating when a partner is below this. */
    renegotiateBelow: 38,
    renegotiationBoost: 20,
    withdrawalCredibilityCost: 3,
    withdrawalRelationCost: 30,
    /** Quarterly reversion of every relation towards its configured (historical) value. */
    relationReversion: 0.03,
  },
  negotiation: {
    /** Value of staying in opposition, which an offer must beat. */
    oppositionValue: 0.4,
    /** Value a support party must get from a confidence-and-supply deal. */
    supportReservation: 0.05,
    officeWeight: 0.8,
    headOfGovernmentBonus: 0.4,
    priorityWeight: 0.15,
    ideologyWeight: 1.0,
    budgetWeight: 0.3,
    relationWeight: 0.3,
    juniorCost: 0.1,
    /** Penalty for a larger party serving under a smaller one, scaled by its leader's ambition. */
    subordinationCost: 0.6,
    supportBase: 0.25,
    concessionValue: 0.3,
    /**
     * Each failed formation round lowers every party's reservation by this much:
     * the longer talks drag on, the costlier opposition and a snap election look.
     */
    formationPressure: 0.15,
    /** Each failed round also widens the formateur's partner search by this ideological distance. */
    searchWidening: 0.15,
  },
  opposition: {
    /** Approval points per unit of question impact. */
    questionApproval: 1,
    questionCredibility: 4,
    backfireCredibility: 2,
    /** Deficit (fraction of GDP) considered acceptable when scrutinising spending. */
    federalDeficitLimit: 0.03,
    stateDeficitLimit: 0.015,
    criticismEffect: 6,
    inquiryQuarters: 2,
    inquiryApproval: 3,
    motionApproval: 1,
    /** Log-odds gained by the questioning party per unit of impact. */
    supportPerImpact: 0.02,
  },
  actions: {
    maxActionsPerParty: 4,
    /** Largest change in a budget ratio per action, pp of GDP. */
    maxBudgetChange: 1.0,
    /** Allowed range for budget ratios. */
    minRatio: 0.02,
    maxRatio: 0.45,
  },
} as const;
