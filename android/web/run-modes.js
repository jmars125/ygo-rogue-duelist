const ERA_NAMES = {
  classic: 'Duel Monsters',
  gx: 'GX',
  '5ds': "5D's",
  zexal: 'ZEXAL',
  'arc-v': 'ARC-V',
  vrains: 'VRAINS',
  modern: 'Modern',
};

const isYearMode = key => key === 'historical' || key === 'world-championship';

export function runModeOptions(key, mode) {
  if (key === 'speed-duel') {
    return (mode.skills || []).map(skill => ({value: String(skill.id), label: skill.name, parameters: {skill: skill.id}}));
  }
  if (isYearMode(key)) {
    const years = mode.years ?? Array.from({length: 28}, (_, index) => 1999 + index);
    return [...new Set(years)]
      .filter(year => Number.isInteger(year) && year >= 1999 && year <= 2026)
      .sort((a, b) => b - a)
      .map(year => ({value: String(year), label: key === 'world-championship'
        ? year + (mode.officialYears?.includes(year) ? ' · Official cutoff' : ' · Year-end rules')
        : String(year), parameters: {year}}));
  }
  if (key === 'generation') {
    const eras = mode.eras ?? Object.keys(ERA_NAMES);
    const options = new Map();
    for (const era of eras) {
      const id = typeof era === 'string' ? era : era?.id;
      if (Object.hasOwn(ERA_NAMES, id) && !options.has(id)) {
        options.set(id, {value: id, label: era?.name || ERA_NAMES[id], parameters: {era: id}});
      }
    }
    return [...options.values()];
  }
  return null;
}

export function historicalSnapshots(mode, year, region) {
  return (mode?.snapshots || []).filter(snapshot => snapshot.date?.slice(0, 4) === String(year)
    && (!region || !snapshot.region || snapshot.region === region));
}

export function runFormatLabel(formats, format, parameters = {}) {
  const id = typeof format === 'string' ? format : format?.id;
  const config = formats?.[id];
  const name = config?.name || (typeof format === 'object' && format?.name) || '';
  const options = (typeof format === 'object' && format?.parameters) || parameters || {};
  const detail = isYearMode(id) ? options.year
    : id === 'generation' ? runModeOptions(id, config || {}).find(era => era.value === options.era)?.label
    : id === 'speed-duel' ? config?.skills?.find(skill => skill.id === options.skill)?.name
    : '';
  const snapshot = id === 'historical' && historicalSnapshots(config, detail, options.region).find(row => row.id === options.snapshot);
  const region = id === 'historical' && options.region;
  return [name, detail, region, snapshot?.name].filter(Boolean).join(' · ');
}

export function runMasterRule(run) {
  const format = run.format;
  if (!format) return 1;
  if (run.loop && !isYearMode(format.id) && !['generation','speed-duel','rush-duel'].includes(format.id)) return 5;
  return format.rules[Math.min(run.round, format.rules.length - 1)];
}
