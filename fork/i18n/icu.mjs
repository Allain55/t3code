// Converts a GT v11 ICU message string to the v12 catalog tree: plain text stays a string,
// otherwise an array of strings and nodes (["name"], ["name","plural",{...}], ...).
// v12 messages take numbers and dates preformatted, as plain variables.
const FORMATTED = new Set(["number", "date", "time"]);
export function icuToTree(message) {
  let i = 0;
  const parseMessage = (inPlural, pluralVar) => {
    const parts = [];
    let text = "";
    const flush = () => { if (text) { parts.push(text); text = ""; } };
    while (i < message.length) {
      const c = message[i];
      if (c === "'") {
        if (message[i + 1] === "'") { text += "'"; i += 2; continue; }
        if (message[i + 1] === "{" || message[i + 1] === "}" || (inPlural && message[i + 1] === "#")) {
          const end = message.indexOf("'", i + 1);
          text += message.slice(i + 1, end); i = end + 1; continue;
        }
        text += c; i++; continue;
      }
      if (c === "}") break;
      if (c === "#" && inPlural) { flush(); parts.push([pluralVar]); i++; continue; }
      if (c === "{") { flush(); parts.push(parseArgument()); continue; }
      text += c; i++;
    }
    flush();
    return parts;
  };
  const skipSpace = () => { while (/\s/.test(message[i])) i++; };
  const readWord = () => { skipSpace(); let s = ""; while (i < message.length && !/[\s,{}]/.test(message[i])) s += message[i++]; return s; };
  const parseArgument = () => {
    i++; // {
    const name = readWord(); skipSpace();
    if (message[i] === "}") { i++; return [name]; }
    if (message[i] !== ",") throw new Error(`bad argument at ${i}: ${message}`);
    i++;
    const type = readWord(); skipSpace();
    if (message[i] === "}") { i++; return FORMATTED.has(type) ? [name] : [name, type]; }
    if (message[i] !== ",") throw new Error(`bad argument at ${i}: ${message}`);
    i++;
    if (type !== "plural" && type !== "select" && type !== "selectordinal") {
      const style = readWord(); skipSpace(); i++; return FORMATTED.has(type) ? [name] : [name, type, style];
    }
    const branches = {};
    for (;;) {
      skipSpace();
      if (message[i] === "}") { i++; break; }
      const key = readWord(); skipSpace();
      if (message[i] !== "{") throw new Error(`bad branch at ${i}: ${message}`);
      i++;
      const parts = parseMessage(type !== "select", name);
      i++; // }
      branches[key] = parts.length === 0 ? "" : parts.length === 1 && typeof parts[0] === "string" ? parts[0] : parts;
    }
    return [name, type, branches];
  };
  const parts = parseMessage(false, null);
  if (i < message.length) throw new Error(`trailing input at ${i}: ${message}`);
  return parts.length === 1 && typeof parts[0] === "string" ? parts[0] : parts.length === 0 ? "" : parts;
}
