import { getLevel, LEVEL_LABEL } from "../utils/levels";

export default function LevelBadge({ kind, value, unit }) {
  const level = getLevel(kind, Number(value), unit);
  if (!level) return null;
  return <span className={`level-badge level-${level}`}>{LEVEL_LABEL[level]}</span>;
}