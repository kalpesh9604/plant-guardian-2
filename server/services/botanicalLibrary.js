// Small, manually summarized reference catalog. Profiles are general guidance, not local measurements.
const publisher = "NC State Extension Gardener Plant Toolbox";
const catalog = [
  { species: "Epipremnum aureum", common: "Golden pothos", family: "Araceae", habit: "Climbing or trailing evergreen",
    light: "Prefers bright indirect light; tolerates lower light.", water: "Allow the potting medium to dry between waterings.",
    tags: ["indirect light", "climbing", "evergreen"], lightCategories: ["bright_indirect"], url: "https://plants.ces.ncsu.edu/plants/epipremnum-aureum/" },
  { species: "Monstera deliciosa", common: "Swiss cheese plant", family: "Araceae", habit: "Climbing perennial",
    light: "The profile lists dappled light and partial shade.", water: "The profile lists moist soil with good drainage.",
    tags: ["filtered light", "climbing", "drainage"], lightCategories: [], url: "https://plants.ces.ncsu.edu/plants/monstera-deliciosa/" },
  { species: "Chlorophytum comosum", common: "Spider plant", family: "Asparagaceae", habit: "Herbaceous perennial",
    light: "Prefers medium light and can tolerate shade; avoid direct sun.", water: "Prefers moist soil and tolerates some dryness.",
    tags: ["shade", "moist soil", "perennial"], lightCategories: ["low", "indirect"], url: "https://plants.ces.ncsu.edu/plants/chlorophytum-comosum/" },
  { species: "Zamioculcas zamiifolia", common: "ZZ plant", family: "Araceae", habit: "Slow-growing rhizomatous perennial",
    light: "Prefers bright indirect light and tolerates low light.", water: "Use draining potting soil and allow it to dry between watering.",
    tags: ["indirect light", "shade", "drainage", "drought"], lightCategories: ["bright_indirect", "low"], url: "https://plants.ces.ncsu.edu/plants/zamioculcas-zamiifolia/" },
  { species: "Dracaena trifasciata", common: "Snake plant", family: "Asparagaceae", habit: "Upright clumping perennial",
    light: "Tolerates low light; partial-day sun is suitable.", water: "Use well-draining soil and let it dry between waterings.",
    tags: ["shade", "drainage", "drought"], lightCategories: [], url: "https://plants.ces.ncsu.edu/plants/dracaena-trifasciata/common-name/snake-plant/" },
  { species: "Ficus elastica", common: "Rubber plant", family: "Moraceae", habit: "Broadleaf evergreen tree",
    light: "The profile recommends partial shade or low light.", water: "The profile recommends relatively dry soil.",
    tags: ["shade", "evergreen"], lightCategories: [], url: "https://plants.ces.ncsu.edu/plants/ficus-elastica/common-name/rubber-plant/" },
  { species: "Philodendron hederaceum", common: "Heartleaf philodendron", family: "Araceae", habit: "Trailing or climbing evergreen",
    light: "Prefers medium light and tolerates lower light.", water: "Keep soil slightly moist and water less in winter.",
    origin: "Mexico and tropical America", propagation: "Stem cuttings", flowering: "Flowers are uncommon in cultivation.",
    petSafety: { summary: "ASPCA lists it as toxic to cats, dogs and horses.", publisher: "ASPCA",
      url: "https://www.aspca.org/pet-care/aspca-poison-control/toxic-and-non-toxic-plants/heartleaf-philodendron" },
    tags: ["climbing", "shade", "moist soil"], lightCategories: ["low", "indirect"], url: "https://plants.ces.ncsu.edu/plants/philodendron-hederaceum/" },
  { species: "Hoya carnosa", common: "Wax plant", family: "Apocynaceae", habit: "Evergreen climbing epiphyte",
    light: "Bright indirect light is preferred.", water: "Use a fast-draining mix and let it dry between waterings.",
    origin: "Southeast Asia, Japan and Taiwan", propagation: "Stem cuttings", flowering: "Established plants can flower on the same spurs repeatedly.",
    petSafety: { summary: "ASPCA lists it as non-toxic to cats, dogs and horses.", publisher: "ASPCA",
      url: "https://www.aspca.org/pet-care/aspca-poison-control/toxic-and-non-toxic-plants/honey-plant" },
    tags: ["indirect light", "climbing", "drainage"], lightCategories: ["bright_indirect"], url: "https://plants.ces.ncsu.edu/plants/hoya-carnosa/" },
  { species: "Tradescantia zebrina", common: "Inch plant", family: "Commelinaceae", habit: "Trailing herbaceous perennial",
    light: "Prefers filtered light; intense sun can fade the foliage.", water: "Use draining soil and let it dry between waterings.",
    origin: "Mexico to Colombia", propagation: "Stem cuttings", flowering: "Small purple flowers occur infrequently indoors.",
    tags: ["filtered light", "drainage", "trailing"], lightCategories: ["indirect", "bright_indirect"], url: "https://plants.ces.ncsu.edu/plants/tradescantia-zebrina/" },
  { species: "Aloe vera", common: "Aloe vera", family: "Asphodelaceae", habit: "Evergreen rosette succulent",
    light: "Suitable for sun or partial shade.", water: "Use succulent mix and allow it to dry completely between waterings.",
    origin: "Arabian Peninsula", propagation: "Division of offsets", flowering: "Mature plants can produce orange to yellow flowers.",
    petSafety: { summary: "ASPCA lists it as toxic to cats, dogs and horses.", publisher: "ASPCA",
      url: "https://www.aspca.org/pet-care/aspca-poison-control/toxic-and-non-toxic-plants/aloe" },
    tags: ["direct light", "drainage", "drought"], lightCategories: ["direct"], url: "https://plants.ces.ncsu.edu/plants/aloe-vera/" },
  { species: "Crassula ovata", common: "Jade plant", family: "Crassulaceae", habit: "Evergreen succulent shrub",
    light: "Prefers a sunny indoor position with some afternoon shade.", water: "Water moderately when the draining mix is dry.",
    origin: "South Africa", propagation: "Leaf or stem cuttings", flowering: "May flower outdoors; indoor flowering is uncommon.",
    petSafety: { summary: "ASPCA lists jade as toxic to cats, dogs and horses.", publisher: "ASPCA",
      url: "https://www.aspca.org/pet-care/aspca-poison-control/toxic-and-non-toxic-plants/jade-plant" },
    tags: ["direct light", "drainage", "drought"], lightCategories: ["direct"], url: "https://plants.ces.ncsu.edu/plants/crassula-ovata/" },
  { species: "Goeppertia orbifolia", common: "Calathea orbifolia", family: "Marantaceae", habit: "Clumping evergreen perennial",
    origin: "Eastern Brazilian rainforest", propagation: "Division", flowering: "Indoor plants rarely flower.",
    light: "Prefers bright indirect light or partial shade.", water: "Keep the draining mix evenly moist without saturating it.",
    tags: ["indirect light", "moist soil", "shade"], lightCategories: ["bright_indirect"], url: "https://plants.ces.ncsu.edu/plants/goeppertia-orbifolia/" }
].map(profile => ({ ...profile, publisher, sourceStatus: "editorial_summary", reviewedAt: "2026-12-20" }));

function findProfiles(query = "") {
  const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1 && !["plant", "plants", "the", "and"].includes(t));
  if (!tokens.length) return catalog;
  return catalog.map(profile => {
    const text = [profile.species, profile.common, profile.family, profile.habit, profile.light, profile.water,
      profile.origin, profile.propagation, profile.flowering, ...profile.tags].filter(Boolean).join(" ").toLowerCase();
    return { profile, score: tokens.filter(t => text.includes(t)).length };
  }).filter(item => item.score === tokens.length).map(item => item.profile);
}
function researchProfiles(query) {
  const stop = new Set(["what", "which", "does", "with", "that", "their", "about", "plant", "plants", "have", "from", "need", "needs", "the", "and", "for", "how"]);
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2 && !stop.has(t));
  const named = catalog.filter(p => terms.some(t => `${p.species} ${p.common}`.toLowerCase().split(/\s+/).includes(t)));
  if (named.length) return named;
  return terms.length ? catalog.filter(p => terms.some(t => [p.species, p.common, p.family, p.light, p.water, p.habit, ...p.tags].join(" ").toLowerCase().includes(t))) : [];
}
module.exports = { catalog, findProfiles, researchProfiles };
