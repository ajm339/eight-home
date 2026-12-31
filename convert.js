import { calibration } from "./temperature.js";
const [amount, unit] = process.argv.slice(2);
if (!amount || !unit) throw Error("Example: node convert.js 108 F");
const level = calibration().convert(
  Number(amount),
  unit.toLowerCase() === "level" ? "level" : unit.toUpperCase(),
);
console.log("Eight Sleep dial level", level);
