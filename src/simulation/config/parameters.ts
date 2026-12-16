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
  actions: {
    maxActionsPerParty: 3,
    /** Largest change in a budget ratio per action, pp of GDP. */
    maxBudgetChange: 1.0,
    /** Allowed range for budget ratios. */
    minRatio: 0.02,
    maxRatio: 0.45,
  },
} as const;
