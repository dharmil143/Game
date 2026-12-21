/**
 * Coefficients of the simulation's equations. The equations themselves live in
 * the modules (see docs/ARCHITECTURE.md for the full list); tuning the game
 * means changing numbers here, not logic.
 */
export const PARAMS = {
  economy: {
    /** Potential real growth, annual %. */
    trendGrowth: 2.4,
    /** Central bank inflation target, %. */
    inflationTarget: 3.0,
    /** National non-accelerating-inflation unemployment rate, %. */
    nairu: 6.5,
    /** Real neutral interest rate, %. */
    neutralRealRate: 1.5,
    /** Weight of the previous policy rate (interest-rate smoothing). */
    rateSmoothing: 0.7,
    /** Debt ratio above which debt drags on private demand, and the drag (annual pp) per 10pp above it. */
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
    /** Inflation per pp of national output gap (demand pull), per quarter. */
    gapInflation: 0.05,
    /** Share of a customs-rate rise passed into consumer prices (× import share of GDP). */
    tariffPassThrough: 0.5,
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
  /** The changing electorate (modules/demographics/update.ts) and inequality (modules/demographics/inequality.ts). */
  electorate: {
    /** Long-run drift of each group's weight, log points a year (ageing and urbanisation). */
    trend: { retirees: 0.012, "young-adults": -0.005, "rural-farmers": -0.01, "urban-professionals": 0.007 } as Record<string, number>,
    /** Groups that follow the sectors they work in: weight ∝ (sector share / opening share)^elasticity. */
    sectorLinks: {
      "rural-farmers": { sectors: ["agriculture"], elasticity: 0.8 },
      "industrial-workers": { sectors: ["manufacturing", "energy", "construction"], elasticity: 0.6 },
      "urban-professionals": { sectors: ["technology"], elasticity: 0.4 },
      "service-workers": { sectors: ["services"], elasticity: 0.5 },
    } as Record<string, { sectors: readonly string[]; elasticity: number }>,
    /** Quarterly pull of each state's composition towards its target. */
    adjustment: 0.04,
    /** Net immigration, % of population a year (part of populationGrowth), and who the newcomers are. */
    baseMigration: 0.3,
    migrantMix: { "young-adults": 0.35, "urban-professionals": 0.25, "service-workers": 0.25, "industrial-workers": 0.15 } as Record<string, number>,
    /** Change in net immigration (% a year) from an act at full strength. */
    migrationActs: { "skilled-migration": 0.4, "border-security": -0.3 } as Record<string, number>,
    // Inequality index (Gini-like, 0..100)
    inequalityBase: 34,
    /** Per pp of unemployment above the NAIRU. */
    inequalityJobs: 0.8,
    /** Per pp of GDP of federal welfare spending above the opening level (negative: welfare narrows it). */
    inequalityWelfare: -1.2,
    /** Per pp of the income tax rate above the opening rate (progressive). */
    inequalityIncomeTax: -0.3,
    /** Per pp of the mean state sales tax above the opening rate (regressive). */
    inequalitySalesTax: 0.4,
    /** Per pp of the corporate tax rate below the opening rate. */
    inequalityCorporate: 0.15,
  },
  /** NPC temperament (modules/npc/strategy.ts): weights, then how far each trait moves the NPC thresholds. */
  strategy: {
    extremity: 1.0,
    extremityCentre: 0.4,
    leaderAmbition: 0.2,
    leaderIntegrity: 0.15,
    small: 1.0,
    smallShare: 0.15,
    trailing: 0.3,
    economic: 0.5,
    competence: 0.15,
    /** Spreads: multiplier = 1 ± spread at the extremes of a trait. */
    questionSpread: 0.6,
    scrutinySpread: 0.3,
    amendSpread: 0.6,
    topplingSpread: 0.7,
    positionChanceSpread: 0.6,
    positionGainSpread: 0.5,
    withdrawSpread: 0.15,
    reserveSpread: 0.6,
    campaignSpread: 0.5,
  },
  /** Objectives and legacy (modules/goals/goals.ts): a scoring layer, read by nothing in the engine. */
  goals: {
    /** Length of a campaign: 25 years. Play may continue after it. */
    campaignQuarters: 100,
    /** Points per objective (national: largest, power, term, flagship, recession, finances, states; regional reuse them). */
    points: { largest: 15, power: 15, term: 15, flagship: 15, recession: 10, finances: 10, states: 5 },
    /** Legacy: up to this many points for delivering the manifesto's priorities. */
    legacy: 15,
    fullTerm: 16,
    soundSpell: 8,
    stateGovernments: 3,
    regionalSeats: 5,
    /**
     * Minor national parties (under majorShare of the opening federal seats, or founded in play) play for a
     * breakthrough rather than power: seats up by breakthroughGain on their opening total (at least minorSeats),
     * portfolioQuarters in federal cabinet, a voteShare result.
     */
    majorShare: 0.15,
    breakthroughGain: 0.5,
    minorSeats: 10,
    portfolioQuarters: 8,
    voteShare: 0.1,
    ratings: ["Legend", "Statesman", "Reformer", "Contender", "Footnote"],
    ratingFloors: [90, 70, 50, 20],
  },
  /** Bond markets (modules/economy/markets.ts). */
  markets: {
    opening: 75,
    /** Confidence target on perfect fundamentals, and what each shortfall costs (points). */
    base: 85,
    /** Per pp of federal debt above debtFree of GDP. */
    debtWeight: 0.6,
    debtFree: 0.5,
    /** Per pp of annualised federal primary deficit (before interest) above deficitFree of GDP. */
    deficitWeight: 4,
    deficitFree: 0.01,
    /** Per pp of inflation above inflationFree. */
    inflationWeight: 2,
    inflationFree: 5,
    /** Per pp of contraction (mean growth of the last two quarters). */
    recessionWeight: 2,
    /** While the federation has no active government. */
    caretaker: 5,
    /** Credit for a primary deficit falling: per pp of GDP it is lower than a year ago, up to consolidationCap points. */
    consolidationWeight: 3,
    consolidationCap: 15,
    /** Quarterly pull towards the target. */
    adjustment: 0.15,
    noiseSd: 1.5,
    /** Confidence lost at once: a federal government defeated on confidence, a federal budget voted down, a snap election called. */
    governmentFell: 5,
    budgetDefeated: 8,
    snapElection: 3,
    /** Panic premium = panic × max(0, (calm − c)/calm)², pp over the policy rate. */
    panic: 7,
    calm: 60,
    /** Share of the panic premium private borrowers pay too (added to the real rate in demand). */
    spreadPassThrough: 0.4,
    /** Extra share of debt repriced per quarter at confidence 0 (scaled from 50). */
    rollover: 0.1,
    /** Lowest confidence for AAA, AA, A, BBB, BB, B (below the last: CCC). */
    ratingFloors: [88, 70, 60, 50, 40, 30],
    /** Agencies move only once confidence is this far past a floor (no flip-flopping). */
    ratingMargin: 2,
    /** Below this confidence NPC federal governments halve the deficit they accept and hold back costly bills. */
    npcNervous: 50,
  },
  /** Aggregate demand: GDP = C + I + G + X − M (modules/economy/update.ts). */
  demand: {
    /** Quarterly share of the output gap that private demand closes (crowding out / slack absorption). */
    gapClosure: 0.1,
    /** Consumption lost per $ of household tax, gained per $ of income support (marginal propensities). */
    mpcTax: 0.6,
    mpcWelfare: 0.8,
    /** Consumption growth (annual pp) lost per pp the real rate exceeds neutral. */
    consumptionRateDrag: 0.3,
    /** ... per pp rise in unemployment last quarter (confidence and lost wages). */
    consumptionJobsDrag: 1.0,
    /** ... per pp of inflation above the opinion tolerance (purchasing power). */
    consumptionInflationDrag: 0.3,
    /** Investment growth lost per pp the real rate exceeds neutral. */
    investmentRateDrag: 1.0,
    /** Accelerator: investment growth per pp of last quarter's growth above potential. */
    accelerator: 1.5,
    /** Investment lost per $ of corporate tax (level effect). */
    investmentTaxResponse: 1.0,
    /** Export growth per pp of potential growth above trend (competitiveness), and lost per pp of inflation above target. */
    exportProductivity: 0.5,
    exportPrices: 0.4,
    /** Import growth per pp of domestic demand growth above potential, and per pp of inflation above target. */
    importDemand: 1.2,
    importPrices: 0.3,
    /** Imports fall by this fraction for each point of customs rate. */
    tariffElasticity: 1.0,
    /** Quarterly pull of the C, I, X, M shares towards the opening composition, so composition cannot drift forever. */
    compositionReversion: 0.02,
    consumptionShockSd: 0.4,
    investmentShockSd: 1.5,
    stateShockSd: 0.3,
    /** World demand for exports: trend, persistence and shock, annual %. */
    worldTrend: 2.5,
    worldPersistence: 0.8,
    worldShockSd: 0.8,
  },
  /** Potential growth = trend + structural + these (annual pp). */
  productivity: {
    /** Per pp of investment share of GDP above the opening share. */
    investment: 0.08,
    /** Per 10 points of mean infrastructure and education quality above the start. */
    services: 0.1,
    /** Policy productivity effects are capped at this total, annual pp, per state. */
    policyCap: 1.0,
  },
  /**
   * Sectors. trend: output growth relative to the state economy; productivity: labour-productivity
   * growth (employment shifts towards sectors that grow faster than their productivity);
   * relativeProductivity: output per worker at the start (1 = average); cyclicality: extra
   * response to growth above potential; rateSensitivity: growth lost per pp real rate above
   * neutral; exportExposure: response to export growth above GDP growth; shockSd: annual pp.
   * Departments whose spending buys from the sector (pp of GDP raises its output by as much).
   */
  sectors: {
    agriculture: { trend: -1.0, productivity: 2.0, relativeProductivity: 0.6, cyclicality: 0.2, rateSensitivity: 0.2, exportExposure: 0.6, shockSd: 3.0, departments: [] },
    manufacturing: { trend: -0.4, productivity: 2.0, relativeProductivity: 1.2, cyclicality: 1.3, rateSensitivity: 0.5, exportExposure: 0.8, shockSd: 0.8, departments: ["defence"] },
    technology: { trend: 1.8, productivity: 2.5, relativeProductivity: 1.8, cyclicality: 1.0, rateSensitivity: 0.4, exportExposure: 0.6, shockSd: 1.0, departments: [] },
    construction: { trend: 0.0, productivity: 0.5, relativeProductivity: 0.9, cyclicality: 2.0, rateSensitivity: 1.2, exportExposure: 0.0, shockSd: 1.0, departments: ["infrastructure", "housing"] },
    services: { trend: 0.2, productivity: 0.8, relativeProductivity: 0.9, cyclicality: 0.7, rateSensitivity: 0.2, exportExposure: 0.1, shockSd: 0.3, departments: ["health", "education"] },
    energy: { trend: -0.3, productivity: 1.5, relativeProductivity: 2.0, cyclicality: 0.6, rateSensitivity: 0.3, exportExposure: 0.7, shockSd: 2.0, departments: [] },
  },
  /** Bases of each tax: rate × base = annual revenue. */
  taxes: {
    /** Household income = wageShare × GDP, shrinking by unemploymentWageElasticity % per pp of unemployment above the natural rate. */
    wageShare: 0.55,
    unemploymentWageElasticity: 1.0,
    /** Profits = profitShare × GDP, moving profitCyclicality % per pp of growth above potential. */
    profitShare: 0.22,
    profitCyclicality: 2.0,
    /** Property and registered-vehicle values as multiples of state GDP. */
    propertyBase: 2.2,
    vehicleBase: 0.3,
    /** Highest rate each tax may be set to. */
    maxRates: {
      incomeTax: 0.6, corporateTax: 0.6, customs: 0.4, otherFederal: 0.2,
      salesTax: 0.25, propertyTax: 0.05, vehicleFees: 0.15, otherState: 0.1,
    },
  },
  /** Income support rises this fraction per pp of national unemployment above the NAIRU (automatic stabiliser). */
  welfareCyclicality: 0.05,
  /** Public services (modules/services/update.ts). Rates are per quarter. */
  services: {
    /** How fast capacity moves towards what funding pays for: hospitals and housing slowly, policing faster. */
    buildRate: { health: 0.08, education: 0.06, infrastructure: 0.05, safety: 0.15, housing: 0.05, environment: 0.06 },
    /** % change in target capacity per % change in funding × efficiency. */
    fundingElasticity: 1.5,
    /** Share of the gap between capacity (plus pressures) and quality closed each quarter. */
    qualityAdjustment: 0.25,
    expectationAdjustment: 0.05,
    satisfactionAdjustment: 0.3,
    /** Satisfaction points per point of quality above expectations, and per point of quality above 50. */
    satisfactionGap: 1.5,
    satisfactionLevel: 0.5,
    /** Quality points per quarter in the service the government prioritises (state government; half for federal). */
    priorityGain: 0.3,
    /** Safety points lost per pp of unemployment above the natural rate. */
    safetyUnemployment: 2,
    /** Environment points lost per unit share of polluting output (energy, manufacturing, ½ agriculture) above the start. */
    pollution: 100,
    /** Housing points gained per unit share of construction above the start. */
    housingSupply: 60,
    /** Total policy efficiency gains are capped at this. */
    efficiencyCap: 0.5,
  },
  /** Policy appeal: how voters choose on parties' positions (modules/opinion/appeal.ts). */
  appeal: {
    /** Utility lost per unit of ideological distance between a group and a party. */
    distanceWeight: 3,
    /** Utility from a manifesto that addresses all of a group's priorities. */
    issueWeight: 1.2,
    /** Credit for a manifesto area the party's factions do not champion (a borrowed issue). */
    borrowedIssue: 0.6,
    /** Log-odds the normal vote moves per log change in policy share, and its limit. */
    effect: 0.7,
    maxShift: 0.8,
    /** Quarterly share of the gap between a party's position and voters' perception that is closed. */
    perceptionLag: 0.15,
  },
  /** Electoral positioning (modules/parties/positioning.ts). */
  positioning: {
    /** Movement of the party line per reposition. */
    step: 0.1,
    /** Quarters between moves, and the window in which reversing one is a flip-flop. */
    cooldown: 4,
    flipWindow: 12,
    flipCredibility: 5,
    /** Faction satisfaction points per unit of distance a move brings the line closer to (or takes it from) the faction. */
    factionShock: 40,
    /** NPCs: points of vote per unit of faction strain, and per point of credibility. */
    strainWeight: 15,
    credibilityWeight: 0.15,
    /** NPCs move only for at least this many points of vote. */
    npcMinGain: 0.25,
    /** Chance an NPC with a worthwhile move makes it in a given quarter. */
    npcChance: 0.5,
  },
  opinion: {
    /**
     * Reaction of a demographic group with concern weight 1 (modules/opinion/groups.ts),
     * approval points per quarter:
     */
    /** per pp of growth above trend. */
    growthEffect: 0.9,
    /** per pp rise in unemployment over the quarter (negative). */
    unemploymentEffect: 2.0,
    /** per pp of inflation above the tolerance (negative). */
    inflationEffect: 0.5,
    inflationTolerance: 4.0,
    /** per pp of GDP rise in household taxes (negative). */
    taxEffect: 1.5,
    /** per pp of GDP rise in corporate tax (negative), and per pp of investment growth above potential. */
    corporateTaxEffect: 1.0,
    investmentEffect: 0.05,
    /** per pp of GDP rise in income support. */
    welfareEffect: 1.5,
    /** Approval points per point of the inequality index rising, × the group's welfare concern. */
    inequalityEffect: 0.6,
    /** per point change in satisfaction with a service, times the group's weight on it. */
    serviceEffect: 0.15,
    /** per pp of the group's sector growing faster than the state economy. */
    sectorEffect: 0.2,
    /** Quarterly pull of approval towards its resting level. */
    approvalReversion: 0.08,
    approvalRestingLevel: 45,
    /** Incumbency fatigue, approval points lost per quarter. */
    fatigue: 0.3,
    /** Approval points per unit of salience of the government's priority. */
    priorityEffect: 2.0,
    approvalNoiseSd: 1.0,
    /** Most approval parliamentary events can move in one quarter (soft cap). */
    parliamentaryCap: 2,
    /** Most approval crises can move in one quarter (soft cap). */
    crisisCap: 4,
    /** New governments start with this approval bonus. */
    honeymoon: 5,
    /** Log-odds change of a governing party per approval point change (lead / partner). */
    leadPartyCoupling: 0.012,
    partnerCoupling: 0.006,
    /** Same for state governments. */
    stateLeadCoupling: 0.01,
    statePartnerCoupling: 0.005,
    /** Junior partners' portfolio credit: log-odds per unit of (salience × area performance) over the areas of the portfolios they hold. */
    portfolioCredit: 0.05,
    /**
     * Log-odds gained from campaigning: coefficient × sqrt(dollars per resident)
     * × max(0, 1 − lift / campaignLiftCap), lift = ln(support / baseline) when
     * positive: campaigns persuade the persuadable, not a whole state.
     */
    campaignEffect: 0.12,
    campaignLiftCap: 0.5,
    /** Quarterly drift of the baseline towards current support, and its pull towards the structural support. */
    baselineDrift: 0.02,
    structuralPull: 0.01,
    /** Quarterly pull of support towards the baseline, in log-odds. */
    supportReversion: 0.04,
    /** Log-odds per quarter from credibility: credibilityEffect × (credibility − 50) / 50. */
    credibilityEffect: 0.02,
    /**
     * Challengers (opinion/challengers.ts). Protest: log-odds per quarter for a party outside a government that is
     * unpopular, protestEffect × max(0, protestApproval − approval)/protestApproval × distance from the government's
     * lead party / 2, unless it was in that government within protestMemory quarters.
     */
    protestEffect: 0.08,
    protestApproval: 60,
    protestMemory: 16,
    /** Issue ownership: log-odds per quarter, ownershipEffect × severity × attention/100, per running crisis in an area the party's factions own. */
    ownershipEffect: 0.12,
    supportNoiseSd: 0.03,
    /** Election-day polling error, log-odds standard deviation. */
    electionNoiseSd: 0.04,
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
    /** Formateurs look for partners within this ideology distance (widened by failed rounds; formation.ts). */
    maxPartnerDistance: 0.95,
    /** Two parties with relations at or below this will not govern together. */
    vetoRelation: -50,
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
    /** Quarters from enactment to the start of implementation (funding and administrative preparation), unless a template says otherwise. */
    implementationLag: 2,
    amendmentDelay: 3,
    /** Credibility lost per 10 % of a party's MPs rebelling. */
    rebellionCredibilityCost: 2,
    /** Log-odds shift per unit of (bill popularity × salience × net yes share) for a party's vote. */
    voteConsequence: 0.6,
    /** Quarters from a repeal's enactment to the act ceasing (and its budget changes being reversed). */
    repealLag: 1,
    /** A government will not repeal an act it enacted itself, nor any act younger than this (quarters). */
    repealMinAge: 4,
    /** NPC governments repeal an act when their stance on the repeal exceeds this. */
    npcRepealStance: 0.2,
  },
  /**
   * Implementation capacity (policies/implementation.ts), fixed when an act is enacted:
   *   capacity = clamp(base + competence·(c/100 − ½) − load·max(0, reforms underway − freeLoad)
   *                    + admin·(administration share / opening share − 1), min, 1)
   * Benefits (economic, sector and service effects) are scaled by capacity; the phase-in
   * is stretched by 1 + delay·(1 − capacity). Budget changes are made in full.
   */
  implementation: {
    base: 0.95,
    competence: 0.4,
    load: 0.06,
    freeLoad: 3,
    admin: 0.35,
    min: 0.35,
    delay: 1.5,
    /** Below this capacity the start of implementation is reported as troubled. */
    troubled: 0.7,
  },
  /**
   * The annual appropriation bill's package (parliament/bills.ts). Every party judges it against its fiscal stance:
   *   supply stance += −weight · (|direction − fiscalStance| − |fiscalStance|)    direction = −(spending + tax)/scale, clamped to ±1
   * so a neutral package changes nothing, and one in the party's direction wins it over.
   * on top of whether it tolerates the government.
   */
  budgetPackage: {
    weight: 0.25,
    scale: 0.6,
    /** NPC governments aim for revenue of opening ratio × (1 − targetSwing × fiscal stance), and stop there. */
    targetSwing: 0.15,
  },
  confidence: {
    /** Quarters of formation without a government before a snap election. */
    maxFormationRounds: 3,
    /** No snap election when a regular election is this close (quarters). */
    snapElectionMinGap: 2,
    /** Investiture: yes when acceptability > yesAbove, abstain when > abstainAbove. */
    investitureYesAbove: 0.35,
    investitureAbstainAbove: 0.0,
    /**
     * Acceptability an outside party loses at full disproportion (negotiation.ts) when voting a government in, or on its
     * budget. Above the best acceptability possible (0.6 + a relation of 100 / 200 = 1.1) less investitureYesAbove, so at
     * full disproportion even a perfect ally at most abstains: 1.1 − 0.8 = 0.3 < 0.35.
     */
    investitureDisproportion: 0.8,
    /** No-confidence: an opposition party votes yes when its appetite exceeds this. */
    noConfidenceThreshold: 0.1,
    /** The official opposition moves no confidence only when polling this far above its last result, or approval is below topplingApproval. */
    topplingPollGain: 0.01,
    /** A legislature that has brought down this many governments by no-confidence since its election is dissolved. */
    defeatsBeforeDissolution: 2,
    topplingApproval: 30,
  },
  stability: {
    restingSatisfaction: 55,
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
    /** Reading other parties in talks (readAssessment): spread of the misreading, and how fast rounds of talks shrink it. */
    readSd: 0.06,
    readLearning: 0.5,
    juniorCost: 0.1,
    /** Penalty for a larger party serving under a smaller one, scaled by its leader's ambition. */
    subordinationCost: 0.6,
    /**
     * Disproportion (negotiation.ts `disproportion`): how far a party outsizes the government it would join, support
     * or vote in, as 0 up to disproportionFrom times the government's seats and 1 at disproportionFrom +
     * disproportionSpan times. A party will not put a government a fraction of its size in office: joining or
     * supporting one costs disproportionCost at full disproportion, whatever its leader's ambition.
     */
    disproportionFrom: 2,
    disproportionSpan: 2,
    disproportionCost: 0.8,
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
    /** Question impact when the party asked about the same area there last quarter. */
    staleQuestion: 0.5,
    /** NPCs ask a question only when its predicted impact exceeds this (a weak question wastes the leader's time). */
    npcQuestionThreshold: 0.15,
  },
  /** Events and crises (modules/events/). */
  crises: {
    /** Most unresolved crises at once, nationally, and per jurisdiction. */
    maxActive: 6,
    maxPerJurisdiction: 2,
    /** Severity below which a crisis is over. */
    resolvedBelow: 0.08,
    /** Severity labels: serious, severe and critical start here. */
    serious: 0.3,
    severe: 0.55,
    critical: 0.8,
    /** Quarterly severity change: escalation × trigger pressure − decay × (1 + responseBoost × mitigation). */
    responseBoost: 2,
    /** Share of a crisis's impacts that responses can remove at most. */
    maxMitigation: 0.8,
    /** Effect of each response quarter on attention towards its target: attention' = A + attentionAdjustment × (target − A). */
    attentionAdjustment: 0.35,
    /** Attention fades as a story ages: target × 1 / (1 + age / attentionHalfLife). */
    attentionHalfLife: 6,
    /** Attention added by each opposition move and each new development. */
    oppositionAttention: 8,
    developmentAttention: 15,
    /** Handling verdict: target = handlingResponse × mitigation − severity × blame; quarterly adjustment towards it. */
    handlingResponse: 2,
    handlingAdjustment: 0.5,
    /** Handling lost when emergency legislation is defeated, or a request for help ignored. */
    defeatedLegislation: 0.3,
    ignoredRequest: 0.25,
    /** Quarters a state's request for federal help may go unanswered before the federation is blamed. */
    requestGrace: 1,
    /** Approval points per quarter at full attention, for a group that cares about the area as much as average (× (handling − blame × severity)). */
    approvalEffect: 1.6,
    /** Scandals: log-odds and credibility the party concerned loses per quarter per unit of severity. */
    scandalSupport: 0.04,
    scandalCredibility: 3,
    /** Leadership crises: faction satisfaction and discipline lost per quarter per unit of severity. */
    leadershipFaction: 4,
    leadershipDiscipline: 0.01,
    /** Coalition strain: partner satisfaction lost per quarter per unit of severity × poor handling, and in a coalition dispute. */
    coalitionStrain: 2,
    disputeStrain: 3,
    /** A scandal this severe forces the minister concerned to resign. */
    resignationSeverity: 0.7,
    /** Deficit (fraction of GDP) beyond which a government has no room for emergency spending. */
    federalBorrowingLimit: 0.08,
    stateBorrowingLimit: 0.04,
    /** Opposition moves: impact of criticism per unit of attention-weighted poor handling, and credibility for a constructive alternative. */
    criticism: 1.2,
    alternativeCredibility: 2,
    supportCredibility: 1.5,
  },
  /** State politics and federal-state relations (Milestone 5). */
  states: {
    /** Counted actions a party may take per quarter in each state (federal and party-wide actions use maxActionsPerParty). */
    maxStateActions: 2,
    /** Share of members' dues kept by the state branch; the branch pays the running cost of its assembly seats. */
    branchDuesShare: 0.4,
    /** Quarterly public funding per state assembly seat, $. */
    branchFundingPerSeat: 4_000,
    /** Organisation (0..100): target = base + range × tanh(branch members / (population × memberScale)), quarterly adjustment. */
    organizationBase: 20,
    organizationRange: 60,
    organizationMemberScale: 0.002,
    organizationAdjustment: 0.1,
    /** Organisation added by campaigning: coefficient × sqrt(dollars per resident). */
    organizationCampaign: 15,
    /** Federal lean (log-odds): federal intention follows federal approval more (+fedExtra × coupling) and state approval less (−stateDiscount × coupling) than state intention; it decays. */
    leanFederalExtra: 1,
    leanStateDiscount: 0.6,
    leanDecay: 0.03,
    leanNoiseSd: 0.01,
    /** Polls: each firm's house effect per party (log-odds, fixed for the game), and the error the
     *  whole industry shares, drawn afresh each electoral cycle, which no average removes. */
    pollHouseSd: 0.06,
    pollIndustrySd: 0.04,
    pollMissQuarters: 12,
    /** After a state election: log-odds shift elsewhere per unit of vote swing, scaled by the state's population relative to the average state. */
    momentum: 0.5,
    /** Credibility per pp of swing, scaled the same way. */
    swingCredibility: 0.15,
    /** A swing against a party of at least this much (pp) is a setback; several within setbackWindow quarters hurt the leadership. */
    setbackSwing: 4,
    setbackWindow: 8,
    setbackFaction: 4,
    setbackCredibility: 1.5,
    /** Quarterly credibility per unit of (approval − 50)/50 of the state governments a party leads, weighted by population. */
    reputation: 0.5,
    /** Share of a state scandal's damage that reaches the party in other states. */
    scandalSpillover: 0.3,
    /** Federal-state relations (−100..100): quarterly reversion to the partisan baseline, and shocks. */
    relationsReversion: 0.1,
    sameParty: 60,
    federalPartnerInState: 35,
    relationsPerPartyRelation: 0.5,
    programmeJoined: 8,
    programmeSuspended: -10,
    federalAssistanceRelations: 10,
    ignoredRequestRelations: -3,
    challengeRelations: -20,
    resistanceRelations: -30,
    /** Federal approval per quarter per unit of (negative relations / 100), times the state's population share. */
    relationsApproval: 1,
    /** Federal programmes: grant range (pp of state GDP a year), state matching per grant point, length, and spacing. */
    minGrant: 0.1,
    maxGrant: 0.5,
    matchRatio: 0.5,
    programmeQuarters: 12,
    /** A state's challenge to the federal government: approval points at stake, and how often. */
    challengeApproval: 1.5,
    challengeFederalApproval: 2,
    challengeCooldown: 4,
  },
  /** Internal party politics (Milestone 6). Equations: parties/factions.ts, parties/leadership.ts, politicians/careers.ts, parties/candidates.ts, parties/branches.ts, parties/organization.ts. */
  /** Organised interests (modules/interests/, config/interests.ts). */
  interests: {
    /** Affinity = clamp(maxAffinity × (1 − distance / affinityScale), ±maxAffinity): how an interest sees a party's ideology. */
    affinityScale: 0.8,
    maxAffinity: 60,
    /** Target standing adds legacy × stake for each live act the party sponsored (federal 1, state population share). */
    legacy: 25,
    /** Standing moves this share of the way to its target each quarter. */
    reversion: 0.08,
    /** Standing per unit of stake for a party's MPs voting yes (net of no) on a bill or treaty, × place weight. */
    vote: 12,
    /** Extra standing for the sponsor of a bill put to the vote, and for the federal lead party when it signs a deal or imposes sanctions (partners half). */
    sponsor: 8,
    /** Courting: standing gained (halved if courted in the last year); interests at odds with it (distance > rivalDistance) lose rivalCost. */
    courtGain: 12,
    rivalDistance: 0.9,
    rivalCost: 3,
    /** Faction satisfaction moves factionEcho × the standing a party wins or loses with an interest tied to it (not drift). */
    factionEcho: 0.25,
    /** Courting makes factions further than this from the interest uneasy: −courtFaction satisfaction. */
    courtFactionDistance: 0.8,
    courtFaction: 2,
    // Money
    /** An interest gives to parties above donateFloor, weight (standing − floor) / (100 − floor) × (1 + access [governing]); it spends all its funds once the weights sum to 1. */
    donateFloor: 20,
    access: 0.5,
    // Endorsements
    /** In the endorseWindow quarters before an election an interest endorses its best party there if its standing is at least endorseThreshold. */
    endorseWindow: 2,
    endorseThreshold: 40,
    /** Log-odds per quarter for the endorsed party: endorseEffect × the share of the state's voters in the interest's base groups (weighted). */
    endorseEffect: 0.06,
    // Pressure on parties and governments
    /** Bill stance (and treaty stance) += lobbyWeight × Σ stake × max(0, standing) / 100: parties listen to friends. */
    lobbyWeight: 0.25,
    /** NPCs court an interest when it would bring at least this much more a quarter (donations) or win an endorsement. */
    npcCourtMin: 60_000,
  },
  internal: {
    // Factions (satisfaction points per quarter unless stated)
    restingSatisfaction: 55,
    /** × (share of the faction's priorities in the manifesto − 0.5). */
    priorityWeight: 3,
    /** × max(0, distance(faction, party line) − 0.3). */
    lineCost: 4,
    /** × max(0, distance(faction, governing coalition's centre) − 0.5), while in a coalition. */
    compromiseCost: 4,
    /** Under a strict whip: × (0.2 + distance(faction, leader's faction)). Free vote: + freeGain. */
    strictCost: 2,
    freeGain: 0.5,
    /** Strength moves by strengthDrift × reach change (pp) × closeness to the leader's faction (−1..1). */
    strengthDrift: 0.006,
    minStrength: 0.03,
    /** The party line moves this far per quarter towards its factions' influence-weighted centre. */
    ideologyDrift: 0.02,
    /** Faction influence = (1 − w) × strength + w × its politicians' share of influence. */
    politicianInfluenceWeight: 0.4,
    /** Discipline added by the whip regime. */
    strictDiscipline: 0.05,
    freeDiscipline: -0.08,
    /** Consultation: satisfaction for the faction consulted (halved if consulted in the last year); the most distant faction loses a third. */
    consultGain: 6,
    /** Adopting a faction's priority: its satisfaction, and the cost to factions that do not share it. */
    priorityGain: 10,
    priorityCost: 3,
    // Leadership
    /** Leadership approval below which ambitious figures may challenge. */
    challengeApproval: 45,
    /** Influence-weighted share of the party a challenger must be able to rely on. */
    challengeBacking: 0.3,
    /** No contest may be called within this many quarters of the last (and of a new leader taking over). */
    contestCooldown: 8,
    contestTemperature: 0.25,
    endorsement: 0.15,
    /** Incumbent's appeal: × (faction's support for the leader − 50) / 50. */
    incumbency: 0.6,
    /** Leaders retire at this age; nobody this close to it (maxLeaderAge) stands for the leadership. */
    leaderRetirementAge: 72,
    maxLeaderAge: 69,
    changeCredibility: 3,
    contestCredibility: 1.5,
    /** Satisfaction lost by a faction on the losing side, × its share against the winner. */
    losingSide: 8,
    defeatedChallengerLoyalty: 25,
    /** Log-odds shift in every state per 50 points of popularity between the new and old leader. */
    leaderPopularityEffect: 0.05,
    // Unity effects
    /** Approval points per quarter lost by governments a party leads, at unity 0 (none above 50). */
    unityApproval: 1,
    /** Log-odds per quarter: unitySupport × (unity − 55) / 45. */
    unitySupport: 0.008,
    /** Partner satisfaction per quarter lost by a divided partner, at unity 0 (none above 50). */
    unityCoalition: 1.5,
    /** Campaign effect × (1 + campaignUnity × (unity − 55)/45) × (1 + campaignLeader × (leader popularity − 50)/50). */
    campaignUnity: 0.3,
    campaignLeader: 0.25,
    /** Coalition value lost when a party's factions cannot stomach the partners: × Σ influence × max(0, distance − 0.6). */
    factionCoalition: 0.15,
    // Politicians
    /** Retirement hazard per quarter: retirementHazard × max(0, age − retirementAge). */
    retirementAge: 64,
    retirementHazard: 0.01,
    /** Quarterly adjustment of popularity, influence and loyalty towards their targets. */
    traitAdjustment: 0.1,
    performanceMemory: 0.85,
    // Candidate selection
    selectionWindow: 4,
    /** Log-odds per election: candidateEffect × clamp((quality − 55) / 25, −1, 1). */
    candidateEffect: 0.05,
    /** Faction strength moves towards the elected slate's shares by slateWeight × national weight. */
    slateWeight: 0.25,
    disputeSupport: 0.03,
    disputeSatisfaction: 5,
    /** Open primaries cost this much per resident. */
    primaryCost: 0.03,
    // Membership and organising
    memberSatisfactionAdjustment: 0.15,
    /** Quarterly membership change × (member satisfaction − 50) / 50. */
    retention: 0.01,
    initiativeQuarters: 4,
    recruitCost: 40,
    /** Member satisfaction over the initiative: engagementEffect × sqrt($ per member). */
    engagementEffect: 0.8,
    /** Organisation over the initiative: investmentEffect × sqrt($ per resident). */
    investmentEffect: 25,
    visitCost: 60_000,
    /** Log-odds next quarter: visitSupport × (leader popularity − 40) / 50. */
    visitSupport: 0.02,
    // Finance
    /** Quarterly small donations per pp of reach, × credibility / 50, more while governing and before elections. */
    donationsPerPoint: 20_000,
    donationsGoverning: 0.3,
    campaignContributions: 0.5,
    /** Legal cap on donations and fundraising together, $ per quarter. */
    donationCap: 3_000_000,
    /** Each fundraising drive in the last year cuts the next one's yield by this factor. */
    fundraisingFatigue: 0.6,
    /** Campaign spending limit in a state over four quarters, $ per resident. */
    campaignLimitPerResident: 2,
  },
  /** International relations and the world economy (modules/international/). */
  world: {
    // Foreign economies
    /** Global cycle c' = ρ·c + ε (pp of growth shared by every economy). */
    cyclePersistence: 0.75,
    cycleShockSd: 0.6,
    /** Chance a quarter of a global crash, and its size (pp off the cycle, drawn uniformly): about one a century. */
    crashChance: 0.012,
    crashShock: [3, 6] as readonly [number, number],
    /** Contagion: past a cycle of −contagionFloor pp, each further pp costs this much domestic investment / consumption growth. */
    contagionFloor: 2,
    contagionInvestment: 1.2,
    contagionConsumption: 0.4,
    /** g' = g* + persistence·(g − g*) + c + commodity, sanction, conflict, health and stability effects + ε. */
    growthPersistence: 0.6,
    countryShockSd: 0.7,
    /** Growth pp per 40 stability points from 60. */
    stabilityGrowth: 0.8,
    /** Growth pp per % change in the energy price × net energy exports / GDP. */
    energyIncome: 0.4,
    /** Growth pp lost while sanctioned, × sanctioner's weight gdp_s / (gdp_s + 4·gdp_t). */
    sanctionDrag: 2.0,
    /** Growth pp lost by countries at war, × intensity. */
    conflictDrag: 5,
    /** Growth pp lost everywhere during a health emergency, × severity. */
    healthDrag: 3,
    inflationAnchoring: 0.15,
    inflationGap: 0.25,
    /** Foreign inflation pp per % change in the energy price. */
    energyInflation: 0.04,
    okun: 0.4,
    unemploymentReversion: 0.1,
    // Commodities: ln p' = ln p + reversion·(ln target − ln p) + cycle·c/100 + ε
    commodityReversion: 0.1,
    commodityCycle: 0.8,
    commodityShockSd: { energy: 0.06, food: 0.035, metals: 0.05 },
    /** Supply premium on the energy target, × conflict intensity (if an energy exporter fights) or per sanctioned exporter, × its net exports share / 0.35. */
    conflictEnergy: 0.35,
    sanctionEnergy: 0.15,
    /** Food premium while a conflict involves a large agricultural exporter (× intensity). */
    conflictFood: 0.12,
    /** A 4-quarter change beyond this (log) is reported as a spike or slump. */
    commodityNews: 0.2,
    // Veridia's trade
    /** Foreign demand of a partner: world trend + elasticity × (g − g*). */
    importDemandElasticity: 1.5,
    /** Access moves this share of the way to its target each quarter (agreements and sanctions phase in). */
    accessAdjustment: 0.3,
    /** Access = exp(−tariffAccess × effective tariff) × (1 − sanction cut) × (1 + agreement) × (1 − conflict loss). */
    tariffAccess: 3,
    sanctionCut: 0.6,
    agreementAccess: 0.03,
    blocAccess: 0.02,
    conflictAccess: 0.3,
    /** Veridian inflation pp per unit of lost import access, × import weight (dearer substitutes). */
    importCost: 3,
    /** Veridian inflation pp per % change in energy and food prices. */
    energyIntensity: 0.03,
    foodIntensity: 0.015,
    /** Veridian sector growth pp per % change in its commodity price. */
    energySector: 0.25,
    agricultureSector: 0.15,
    // Foreign politics
    supportReversion: 0.06,
    supportGrowth: 0.012,
    supportInflation: 0.004,
    supportUnemployment: 0.006,
    incumbentFatigue: 0.002,
    electionNoise: 0.03,
    foreignSeats: 100,
    stabilityReversion: 0.06,
    stabilityBase: {
      parliamentaryDemocracy: 72, presidentialRepublic: 64, constitutionalMonarchy: 78,
      absoluteMonarchy: 66, authoritarianRepublic: 58, oneParty: 72,
    },
    /** Stability points per pp of growth below potential, per pp of inflation above 8, × conflict intensity, per sanction (× weight), per aid. */
    stabilityGrowth2: 1.2,
    stabilityInflation: 0.5,
    stabilityConflict: 12,
    stabilitySanctions: 6,
    stabilityAid: 2,
    /** Below this stability, unrest; democracies' coalitions may collapse, autocracies may fall. */
    unrestStability: 40,
    coalitionCollapse: 0.06,
    breakdownStability: 28,
    /** Quarterly chance of a coup or revolution: breakdownHazard × (breakdown − stability)/breakdown. */
    breakdownHazard: 0.25,
    /** Share of breakdowns that end in democratisation rather than a takeover. */
    democratisation: 0.35,
    successionHazard: 0.01,
    managedShare: 0.75,
    // Relations: r' = r + reversion·(base − r) + shocks;  trust' = trust + trustReversion·(50 + r/2 − trust)
    relationsReversion: 0.08,
    trustReversion: 0.04,
    alignmentWeight: 30,
    regimeAffinity: 12,
    tradeRelations: 15,
    agreementRelations: { trade: 5, partnership: 10, treaty: 6, membership: 4 },
    /** Relations lost per partner (partnership or security pact) the other side is hostile to, × that hostility/100. */
    blocTension: 25,
    sharedOrganisation: 6,
    disputeRelations: 40,
    conflictRelations: 90,
    sanctionRelations: 35,
    recallRelations: 15,
    rivalry: 15,
    // Diplomatic acts
    sanctionShock: 20,
    sanctionTrust: 10,
    recallShock: 10,
    /** Talks: relations gain spread over talksQuarters, × trust/50; and dispute intensity cut. */
    talksGain: 10,
    talksQuarters: 3,
    talksDispute: 0.06,
    talksCooldown: 4,
    /** Aid: relations and stability gain × min(1, annual / (aidScale × recipient GDP)). */
    aidRelations: 10,
    aidScale: 0.002,
    aidQuarters: 4,
    aidMaxShareOfGdp: 0.005,
    brokenTrust: 25,
    keptTrust: 0.05,
    rejectedRelations: 3,
    agreementQuarters: { trade: 40, partnership: 20, treaty: 40, membership: 0 },
    /** Treaties: a partner accepts when value ≥ 0 (see diplomacy.ts). */
    securitySpending: 0.015,
    // NPC foreign policy (same rules for every country, Veridia's NPC governments included)
    npcActionChance: 0.3,
    npcTradeRelations: 20,
    npcPartnershipRelations: 45,
    npcSanctionRelations: -45,
    /** Relations below which a country sanctions one at war with its partners or security allies. */
    npcAllySanctionRelations: -15,
    npcLiftRelations: -25,
    npcRecallRelations: -60,
    npcRestoreRelations: -35,
    npcAidStability: 35,
    npcAidShare: 0.0005,
    retaliation: 0.7,
    tariffStep: 0.02,
    maxTariff: 0.3,
    /** Protectionist governments raise tariffs at most this far above their opening level. */
    tariffCreep: 0.08,
    /** Quarters before a turned-down agreement may be proposed again. */
    proposalCooldown: 8,
    // Disputes and conflicts
    disputeOnset: 0.015,
    disputeDrift: 0.03,
    conflictIntensity: 0.75,
    conflictHazard: 0.12,
    conflictDecay: 0.07,
    healthHazard: 0.006,
    healthDecay: 0.12,
  },
  actions: {
    maxActionsPerParty: 4,
    /** Slots a big move uses (no confidence, repeal, treaty proposal, challenge to the federation, leadership challenge). */
    bigMoveCost: 2,
    /** Largest change in a budget ratio per action, pp of GDP. */
    maxBudgetChange: 1.0,
    /** Largest change in one tax rate per action, percentage points. */
    maxTaxChange: 5.0,
    /** Allowed range for budget ratios. */
    minRatio: 0.02,
    maxRatio: 0.45,
  },
  /** Standing orders (parties/standing.ts): routine campaigning and question time without action slots. */
  standing: {
    /** A new party's plan: share of national cash spent a quarter, and cash kept back, $. */
    defaultShare: 0.2,
    defaultReserve: 400_000,
    maxShare: 0.5,
    /** Branches campaign from their own funds in the quarters before their state's election, keeping this much, $. */
    branchWindow: 4,
    branchReserve: 50_000,
  },
  /** Opening branches in new states and turning national (parties/expansion.ts). */
  expansion: {
    /** Cost of opening a branch: base + per resident, $. */
    branchBaseCost: 150_000,
    branchCostPerResident: 0.05,
    /** Prospect weights (sum 1): appeal of the party's positions there, a neighbouring branch, voters like those it already has, discontent with the state government. */
    appealWeight: 0.4,
    neighbourWeight: 0.25,
    similarityWeight: 0.2,
    discontentWeight: 0.15,
    /** Demographic similarity (cosine) below this counts for nothing, at 1 for everything. */
    similarityFloor: 0.85,
    /** State approval at which discontent is nil, and the range over which it reaches 1. */
    discontentFrom: 55,
    discontentRange: 30,
    /** Opening vote intention: minShare + shareRange × prospect. */
    minShare: 0.004,
    shareRange: 0.026,
    /** Founding members: cadre × (0.5 + prospect). */
    cadre: 800,
    /** Politicians recruited for a new branch (two at least: a leader and a deputy). */
    recruits: 5,
    /** Politicians recruited into federal politics when a regional party turns national. */
    federalRecruits: 6,
    /** Turning national needs branches in this many states and seats somewhere outside the home state, or federal seats. */
    nationalBranches: 3,
    /** Regionalist factions lose this much satisfaction when the party turns national; every other faction gains half. */
    nationalStrain: 15,
    credibilityGain: 3,
    /** NPC expansion: the best prospect must reach this, with cash to spare (multiples of the cost) and a home branch this organised. */
    npcMinProspect: 0.6,
    npcCashMultiple: 3,
    npcMinOrganisation: 55,
    npcChance: 0.12,
    /** NPC regional parties go national once this share of their voters lives outside the home state. */
    npcNationalOutside: 0.45,
    /** Spread of the opening share around the prospect's (log scale). */
    openingSd: 0.35,
  },
  /**
   * Founding a party (parties/createParty.ts foundingStart): multipliers on NEW_PARTY's members, money and opening vote,
   * and the credibility it starts with. Grassroots: many members, little money. Professional: money and a tight
   * organisation, few members. Publicity: a bigger launch and name recognition, but thinner foundations and doubts.
   */
  founding: {
    balanced: { members: 1, cash: 1, support: 1, credibility: 50 },
    grassroots: { members: 1.8, cash: 0.6, support: 0.9, credibility: 52 },
    professional: { members: 0.7, cash: 1.5, support: 0.9, credibility: 50 },
    publicity: { members: 0.8, cash: 0.8, support: 1.5, credibility: 45 },
  },
  /** Campaign focus (opinion/update.ts campaignFit): how much a message's fit multiplies a campaign's reach. */
  campaignFocus: {
    /** Area fit: 1 + area × (relative salience × belief − 1). */
    area: 0.5,
    /** Belief: the party's brand 1, its manifesto or state priorities borrowedIssue, anything else this. */
    unbelieved: 0.3,
    /** Group fit: 1 + group × (share × groups − 1) × closeness, closeness 1 − distance / 2. */
    group: 0.35,
    min: 0.5,
    max: 1.6,
  },
  /** Ministerial appointments (government/reshuffle.ts). */
  reshuffle: {
    /** Satisfaction of the dropped minister's faction, per 10 points of their influence. */
    droppedFaction: 4,
    /** Credibility cost of dropping a minister, per 10 points of their popularity above 50. */
    popularCost: 0.6,
    /** A politician must have been in a post this many quarters before being moved again without comment. */
    settleQuarters: 2,
  },
  /** Bills withdrawn by their sponsor (parliament/bills.ts). */
  withdrawal: {
    /** Credibility a sponsor loses: a government climbdown costs more than a private member's. */
    governmentCredibility: 1.5,
    privateCredibility: 0.5,
  },
  /** Partners' demands outside renegotiation (coalition/demands.ts). */
  demands: {
    /** Below this satisfaction a partner may raise a demand, with chance chance × (threshold − satisfaction) / threshold a quarter. */
    threshold: 50,
    chance: 0.5,
    /** Quarters the lead party has to answer. */
    answerQuarters: 2,
    /** Quarters after an answer before the same partner raises another. */
    cooldown: 4,
    /** Partner satisfaction when a demand is met, refused or ignored. */
    acceptedBoost: 12,
    refusedCost: 8,
    lapsedCost: 10,
  },
  /** Faction splits and breakaways (parties/splits.ts). Kept rare on purpose: several conditions must hold at once. */
  splits: {
    /** A faction is in unrest while its satisfaction is below this. */
    unrestBelow: 28,
    /** Quarters of unrest in a row before the faction may walk out. */
    unrestQuarters: 3,
    /** Smallest faction (share of the party) that can found a party of its own. */
    minStrength: 0.1,
    /** Smallest distance between the faction and the party line for a walkout (a faction near the line stays and fights). */
    minDistance: 0.25,
    /** Chance a quarter that a faction meeting every condition walks out. */
    chance: 0.12,
    /** Quarters after any split or merger before another faction walks out on its own. */
    cooldown: 20,
    /** Of the faction's share, the part of the party's seats, vote, members and money that goes with it. */
    seatShare: 0.7,
    voteShare: 0.5,
    memberShare: 0.6,
    cashShare: 0.3,
    /** The new party's credibility, and what the party left behind loses. */
    newCredibility: 45,
    parentCredibilityCost: 4,
    /** Relations between the two parties after the split, and how far the others' views of the newcomer follow the parent's. */
    splitRelation: -40,
    /** A breakaway the leadership leads: the faction must be at least this strong, and it takes two action slots. */
    breakawayMinStrength: 0.08,
  },
  /** Party mergers (parties/mergers.ts). */
  mergers: {
    /** Two parties further apart than this cannot merge at all (ideological distance; the scenario's parties span about 1.3). */
    maxDistance: 0.6,
    /** National vote share (or half the home-state share) under which a party feels small enough to want a merger. */
    smallShare: 0.08,
    /** Weights of the decision score: closeness of the two lines, relations, the deciding party's weakness. */
    closenessWeight: 0.5,
    relationWeight: 0.3,
    weaknessWeight: 0.4,
    /** A party accepts when its score reaches this. */
    acceptAt: 0.55,
    /** The absorber gains the other's voters (absorberBonus) but its line is diluted by (1 − closeness) × the other's share of the two. */
    absorberBonus: 0.25,
    /** Quarters an offer stays open. */
    answerQuarters: 2,
    /** An accepted merger waits while coalition talks involving either party run, at most this many quarters. */
    maxWait: 4,
    /** NPC parties only propose when small themselves, to a party closer than npcMaxDistance, on relations of at least
     *  npcMinRelation, when both would agree, with chance npcChance a quarter, never within cooldown quarters of another
     *  split or merger. */
    npcMaxDistance: 0.4,
    npcMinRelation: 0,
    npcChance: 0.03,
    cooldown: 20,
    /** Credibility the merged party gains as a bigger, united force. */
    credibilityGain: 2,
  },
  /** NPC governments replacing a failing minister (npc/decide.ts); the same appointMinister rules as a player. */
  npcReshuffle: {
    /** Only a minister whose performance is below this is considered. */
    performanceBelow: 38,
    /** The replacement's standing must beat the minister's by this much. */
    margin: 8,
    /** Chance a quarter that a governing NPC party acts on a failing minister. */
    chance: 0.25,
  },
} as const;

export const FOUNDING_STRATEGIES = ["balanced", "grassroots", "professional", "publicity"] as const;
export type FoundingStrategy = (typeof FOUNDING_STRATEGIES)[number];
