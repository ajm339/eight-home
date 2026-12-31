import { calibration } from "../eight-sleep/temperature.ts";
const [amount, unit] = process.argv.slice(2);
if (!amount || !unit) throw Error("Example: npm run convert -- 108 F");
const level = calibration().convert(
  Number(amount),
  unit.toLowerCase() === "level" ? "level" : unit.toUpperCase(),
);
console.log("Eight Sleep dial level", level);
