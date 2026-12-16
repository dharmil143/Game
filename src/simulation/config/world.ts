/**
 * The world around Veridia: foreign countries, international organisations and
 * the disputes open at the start. Pure data, validated by `WorldConfigSchema`
 * (schema.ts). All countries are fictional.
 *
 * Units: population in people, GDP in US-dollar-equivalent per year, rates in
 * annual %. `trade.exportShare` / `importShare` are each country's share of
 * Veridia's exports and imports at the start (the rest of the world takes the
 * remainder). `energyBalance` is net energy exports as a share of GDP
 * (negative: importer). Political groups carry an ideology (as parties do),
 * `openness` (−1 protectionist .. 1 free trade and engagement) and
 * `hawkishness` (0 .. 1). Relations run from −100 to 100.
 */
import type { WorldConfig } from "./schema.js";

export const WORLD: WorldConfig = {
  veridia: { military: 40, region: "Inner Sea" },
  countries: [
    {
      id: "calderra", name: "Calderra", region: "Inner Sea", neighbour: true,
      population: 18_000_000, gdp: 190e9, potentialGrowth: 2.0, growth: 2.1, inflation: 2.6, inflationTarget: 2.5, unemployment: 6.0, naturalUnemployment: 6.0,
      governmentType: "parliamentaryDemocracy", termQuarters: 16, nextElectionTurn: 6, stability: 74, military: 35, tariff: 0.03, energyBalance: -0.03,
      groups: [
        { id: "labour", name: "Calderran Labour", ideology: { economic: -0.4, social: -0.2 }, openness: 0.3, hawkishness: 0.2, share: 0.36 },
        { id: "civic", name: "Civic Alliance", ideology: { economic: 0.3, social: 0.1 }, openness: 0.6, hawkishness: 0.3, share: 0.4 },
        { id: "first", name: "Calderra First", ideology: { economic: 0.2, social: 0.6 }, openness: -0.5, hawkishness: 0.6, share: 0.24 },
      ],
      rulingGroupIds: ["civic"], leader: "Ines Varga",
      sectors: ["services", "manufacturing", "agriculture"], interests: ["openTrade", "regionalSecurity"],
      trade: { exportShare: 0.22, importShare: 0.2 },
      names: { given: ["Ines", "Tomas", "Mira", "Pavel", "Lena", "Ivo"], family: ["Varga", "Holub", "Brenner", "Sorel", "Kadar", "Lisk"] },
    },
    {
      id: "norvania", name: "Kingdom of Norvania", region: "Northern Reach", neighbour: true,
      population: 9_000_000, gdp: 310e9, potentialGrowth: 1.6, growth: 1.7, inflation: 2.2, inflationTarget: 2.0, unemployment: 4.2, naturalUnemployment: 4.0,
      governmentType: "constitutionalMonarchy", termQuarters: 16, nextElectionTurn: 9, stability: 86, military: 30, tariff: 0.02, energyBalance: 0.08,
      groups: [
        { id: "social", name: "Social Union", ideology: { economic: -0.3, social: -0.4 }, openness: 0.5, hawkishness: 0.2, share: 0.38 },
        { id: "moderates", name: "Moderates", ideology: { economic: 0.3, social: -0.1 }, openness: 0.7, hawkishness: 0.3, share: 0.42 },
        { id: "heritage", name: "Heritage Party", ideology: { economic: 0.4, social: 0.5 }, openness: -0.2, hawkishness: 0.5, share: 0.2 },
      ],
      rulingGroupIds: ["moderates"], leader: "Astrid Holm",
      sectors: ["energy", "services", "technology"], interests: ["energyExports", "humanRights", "openTrade"],
      trade: { exportShare: 0.12, importShare: 0.13 },
      names: { given: ["Astrid", "Erik", "Sigrun", "Leif", "Maja", "Olav"], family: ["Holm", "Lindqvist", "Berg", "Aune", "Strand", "Dahl"] },
    },
    {
      id: "sereth", name: "Sereth Republic", region: "Inner Sea", neighbour: true,
      population: 41_000_000, gdp: 160e9, potentialGrowth: 4.0, growth: 4.2, inflation: 6.5, inflationTarget: 5.0, unemployment: 9.0, naturalUnemployment: 8.5,
      governmentType: "presidentialRepublic", termQuarters: 20, nextElectionTurn: 10, stability: 56, military: 50, tariff: 0.08, energyBalance: -0.02,
      groups: [
        { id: "front", name: "Popular Front", ideology: { economic: -0.3, social: 0.4 }, openness: -0.3, hawkishness: 0.6, share: 0.52 },
        { id: "renewal", name: "Renewal Movement", ideology: { economic: 0.4, social: -0.1 }, openness: 0.5, hawkishness: 0.3, share: 0.48 },
      ],
      rulingGroupIds: ["front"], leader: "Dara Mehtab",
      sectors: ["agriculture", "manufacturing", "construction"], interests: ["territory", "regionalInfluence", "protectedIndustry"],
      trade: { exportShare: 0.08, importShare: 0.1 },
      names: { given: ["Dara", "Kian", "Roshan", "Leyla", "Arash", "Nesrin"], family: ["Mehtab", "Sarvani", "Kordi", "Alavi", "Tehrani", "Bahar"] },
    },
    {
      id: "kassandar", name: "Kingdom of Kassandar", region: "Gulf of Kassar", neighbour: false,
      population: 28_000_000, gdp: 420e9, potentialGrowth: 2.5, growth: 2.6, inflation: 2.0, inflationTarget: 2.0, unemployment: 8.0, naturalUnemployment: 8.0,
      governmentType: "absoluteMonarchy", termQuarters: null, nextElectionTurn: null, stability: 68, military: 60, tariff: 0.05, energyBalance: 0.35,
      groups: [
        { id: "court", name: "Royal Court", ideology: { economic: 0.2, social: 0.8 }, openness: 0.2, hawkishness: 0.5, share: 0.55 },
        { id: "princes", name: "Reformist Princes", ideology: { economic: 0.4, social: 0.3 }, openness: 0.6, hawkishness: 0.3, share: 0.25 },
        { id: "clerics", name: "Clerical Opposition", ideology: { economic: -0.1, social: 0.9 }, openness: -0.6, hawkishness: 0.7, share: 0.2 },
      ],
      rulingGroupIds: ["court"], leader: "King Faisar al-Kassar",
      sectors: ["energy", "construction", "services"], interests: ["energyExports", "regionalInfluence"],
      trade: { exportShare: 0.05, importShare: 0.09 },
      names: { given: ["Faisar", "Rahim", "Tariq", "Nasser", "Zayan", "Hakim"], family: ["al-Kassar", "al-Nouri", "al-Rahim", "al-Tariq", "al-Hadid", "al-Sami"] },
    },
    {
      id: "dravonia", name: "Dravonian Republic", region: "Eastern Steppe", neighbour: false,
      population: 55_000_000, gdp: 520e9, potentialGrowth: 2.0, growth: 1.8, inflation: 7.0, inflationTarget: 6.0, unemployment: 6.0, naturalUnemployment: 6.0,
      governmentType: "authoritarianRepublic", termQuarters: 24, nextElectionTurn: 14, stability: 60, military: 80, tariff: 0.1, energyBalance: 0.15,
      groups: [
        { id: "restoration", name: "National Restoration", ideology: { economic: 0.0, social: 0.7 }, openness: -0.4, hawkishness: 0.9, share: 0.6 },
        { id: "platform", name: "Civic Platform", ideology: { economic: 0.3, social: -0.2 }, openness: 0.6, hawkishness: 0.2, share: 0.25 },
        { id: "officers", name: "Officers' Council", ideology: { economic: -0.1, social: 0.6 }, openness: -0.6, hawkishness: 1.0, share: 0.15 },
      ],
      rulingGroupIds: ["restoration"], leader: "Viktor Sarkov",
      sectors: ["energy", "manufacturing", "agriculture"], interests: ["regionalInfluence", "territory", "energyExports"],
      trade: { exportShare: 0.04, importShare: 0.07 },
      names: { given: ["Viktor", "Oleg", "Irina", "Dmitar", "Yana", "Bogdan"], family: ["Sarkov", "Velin", "Drozdov", "Markova", "Petrin", "Kolev"] },
    },
    {
      id: "aurelia", name: "Aurelian Federation", region: "Western Ocean", neighbour: false,
      population: 330_000_000, gdp: 26e12, potentialGrowth: 2.0, growth: 2.1, inflation: 3.0, inflationTarget: 2.0, unemployment: 4.5, naturalUnemployment: 4.5,
      governmentType: "presidentialRepublic", termQuarters: 16, nextElectionTurn: 7, stability: 70, military: 100, tariff: 0.04, energyBalance: 0.0,
      groups: [
        { id: "federalists", name: "Federalist Party", ideology: { economic: 0.4, social: 0.3 }, openness: 0.2, hawkishness: 0.6, share: 0.49 },
        { id: "progressives", name: "Progressive Party", ideology: { economic: -0.2, social: -0.5 }, openness: 0.5, hawkishness: 0.4, share: 0.51 },
      ],
      rulingGroupIds: ["progressives"], leader: "Celia Morrow",
      sectors: ["technology", "services", "manufacturing"], interests: ["globalInfluence", "openTrade", "regionalSecurity"],
      trade: { exportShare: 0.2, importShare: 0.15 },
      names: { given: ["Celia", "Grant", "Dana", "Marcus", "Elena", "Wesley"], family: ["Morrow", "Hale", "Whitcomb", "Ortega", "Bryce", "Calloway"] },
    },
    {
      id: "qarinth", name: "Qarinth People's Union", region: "Far East", neighbour: false,
      population: 1_300_000_000, gdp: 18e12, potentialGrowth: 4.5, growth: 4.6, inflation: 2.0, inflationTarget: 2.5, unemployment: 5.0, naturalUnemployment: 5.0,
      governmentType: "oneParty", termQuarters: 20, nextElectionTurn: 11, stability: 76, military: 90, tariff: 0.07, energyBalance: -0.04,
      groups: [
        { id: "reform", name: "Reform Wing", ideology: { economic: 0.1, social: 0.4 }, openness: 0.5, hawkishness: 0.5, share: 0.55 },
        { id: "orthodox", name: "Orthodox Wing", ideology: { economic: -0.3, social: 0.6 }, openness: -0.1, hawkishness: 0.8, share: 0.45 },
      ],
      rulingGroupIds: ["reform"], leader: "Chairman Lio Weng",
      sectors: ["manufacturing", "technology", "construction"], interests: ["globalInfluence", "openTrade", "protectedIndustry", "energySecurity"],
      trade: { exportShare: 0.15, importShare: 0.2 },
      names: { given: ["Lio", "Han", "Mei", "Tao", "Shen", "Yun"], family: ["Weng", "Kao", "Lin", "Zhou", "Fen", "Ruan"] },
    },
  ],
  relations: [
    { a: "veridia", b: "calderra", relations: 55, trust: 65 },
    { a: "veridia", b: "norvania", relations: 45, trust: 60 },
    { a: "veridia", b: "sereth", relations: 0, trust: 35 },
    { a: "veridia", b: "kassandar", relations: 10, trust: 40 },
    { a: "veridia", b: "dravonia", relations: -20, trust: 25 },
    { a: "veridia", b: "aurelia", relations: 45, trust: 60 },
    { a: "veridia", b: "qarinth", relations: 15, trust: 40 },
    { a: "calderra", b: "norvania", relations: 50, trust: 60 },
    { a: "calderra", b: "sereth", relations: 10, trust: 40 },
    { a: "calderra", b: "dravonia", relations: -10, trust: 30 },
    { a: "calderra", b: "aurelia", relations: 40, trust: 55 },
    { a: "norvania", b: "dravonia", relations: -30, trust: 25 },
    { a: "norvania", b: "aurelia", relations: 50, trust: 60 },
    { a: "sereth", b: "dravonia", relations: 30, trust: 45 },
    { a: "sereth", b: "kassandar", relations: 20, trust: 40 },
    { a: "kassandar", b: "aurelia", relations: 30, trust: 45 },
    { a: "kassandar", b: "qarinth", relations: 30, trust: 45 },
    { a: "dravonia", b: "aurelia", relations: -40, trust: 20 },
    { a: "dravonia", b: "qarinth", relations: 35, trust: 45 },
    { a: "aurelia", b: "qarinth", relations: -25, trust: 25 },
  ],
  organizations: [
    {
      id: "isec", name: "Inner Sea Economic Community", kind: "tradeBloc", members: ["calderra", "norvania"],
      duesShareOfGdp: 0.0005, description: "A customs union: members trade without tariffs and may not sanction one another.",
    },
    {
      id: "concord", name: "Concord of Nations", kind: "global", members: ["veridia", "calderra", "norvania", "sereth", "kassandar", "dravonia", "aurelia", "qarinth"],
      duesShareOfGdp: 0.0002, description: "The global forum. Members pay dues; leaving costs goodwill everywhere.",
    },
    {
      id: "nsp", name: "Northern Security Pact", kind: "security", members: ["aurelia", "norvania", "calderra"],
      duesShareOfGdp: 0.0001, description: "A defence alliance. Members are expected to spend at least 1.5 % of GDP on defence.",
    },
  ],
  disputes: [
    { countries: ["veridia", "sereth"], issue: "water rights in the Selm valley", intensity: 0.3 },
    { countries: ["norvania", "dravonia"], issue: "the northern shelf boundary", intensity: 0.4 },
    { countries: ["sereth", "calderra"], issue: "fishing grounds in the Inner Sea", intensity: 0.15 },
  ],
};
