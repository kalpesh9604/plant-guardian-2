const normalize = text => text.trim().toLowerCase();
function resolvePlant(name, plants) {
  const matches = plants.filter(p => normalize(p.name) === normalize(name));
  return matches.length === 1 ? matches[0] : null;
}
export function parsePlantCommand(text, plants) {
  const command = text.trim();
  if (/^(add (this|a) plant|add this plant to my collection)$/i.test(command)) return { type: "add" };
  if (/^(show|list) (my )?plants (that )?(may )?need(ing)? attention$/i.test(command)) return { type: "attention" };
  if (/^find plants suitable for my balcony$/i.test(command)) return { type: "placement" };
  const rename = command.match(/^rename (.+?) to (.+)$/i);
  const water = command.match(/^(?:record (?:that )?I watered |watered |record watering (?:for )?)(.+?) today$/i);
  const summary = command.match(/^summar(?:ize|ise) (.+?)(?:'s history| history)?$/i);
  const compare = command.match(/^compare (.+?) (?:photos|photographs)(?: with last month)?$/i);
  const explain = command.match(/^explain (?:why )?(.+?)(?:'s)? leaves (?:look different|changed)$/i);
  const match = rename || water || summary || compare || explain;
  if (!match) return { type: "unsupported" };
  const plant = resolvePlant(match[1], plants);
  if (!plant) return { type: "unresolved", name: match[1] };
  if (rename) {
    const name = rename[2].trim();
    return name && name.length <= 120 ? { type: "rename", plant, name } : { type: "unsupported" };
  }
  return { type: water ? "water" : summary ? "summary" : explain ? "explain" : "compare", plant };
}
