export function measureAtPoint(entries, x, y) {
  // The shared barline belongs to the measure on its right.
  const contains = ([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom;
  const matches = entries.filter(({box,numberBox}) => contains(box) || (numberBox && contains(numberBox)));
  return matches.length === 1 ? matches[0].number : null;
}

export function measureOccurrence(plan, number, current) {
  const matches=plan.measures.filter(m=>m.number===number);
  return matches.find(m=>m.category===current?.category && m.key===current.key && m.iteration===current.iteration) ?? matches[0];
}

export function moveMeasure(plan, current, group, direction) {
  if (!current) return;
  if (group==='measure') return plan.measures[plan.measures.indexOf(current)+direction];
  if (!current[group]) return;
  const sections=plan.measures.filter((m,i,all)=>m[group] && (i===0 || m[group]!==all[i-1][group]));
  const next=sections[sections.findIndex(m=>m[group]===current[group])+direction];
  if (group==='key' && next?.category!==current.category) return;
  return next;
}
