// The one list of age groups in the panel, in order (8 groups; client approved in writing 12 Dec 2026, backend 507a0b8).
// key   = the value the backend stores and sends (profile.ageGroup); never shown, never changed.
// label = what admins read; the same names as the backend's src/utils/ageGroup.js (and the app's en.json age_group.*).
//         Keys keep their old spelling ("Yuvak/Yuvatis A", "Yuvaks/Yuvatis B"); only the labels changed.
export const AGE_GROUPS = [
  { key: 'Shishu', label: 'Shishu' },
  { key: 'Bals/Balikas A', label: 'Bals/Balikas A' },
  { key: 'Bals/Balikas B', label: 'Bals/Balikas B' },
  { key: 'Bals/Balikas C', label: 'Bals/Balikas C' },
  { key: 'Kishors/Kishoris', label: 'Kishor/Kishori' },
  { key: 'Yuvak/Yuvatis A', label: 'Yuvak/Yuvati A' },
  { key: 'Yuvaks/Yuvatis B', label: 'Yuvak/Yuvati B' },
  { key: 'Vadil', label: 'Vadil' },
];

// Keys from the 9-group list that the server may still send (old rows); never offered in a picker.
export const OLD_AGE_GROUPS = {
  'Kishors/Kishoris A': 'Kishor/Kishori (old)',
  'Kishors/Kishoris B': 'Kishor/Kishori (old)',
};

const BY_KEY = { ...OLD_AGE_GROUPS, ...Object.fromEntries(AGE_GROUPS.map((g) => [g.key, g.label])) };

/** Display name for a stored age-group key; null/empty stays null, an old key reads "… (old)", an unknown key is shown as is. */
export const ageGroupLabel = (key) => (key ? BY_KEY[key] ?? key : null);

/** Keys in age order, old keys kept (they show as "… (old)"); unknown keys are dropped. */
export const sortAgeKeys = (keys) => {
  const order = [...AGE_GROUPS.map((g) => g.key)];
  order.splice(order.indexOf('Kishors/Kishoris') + 1, 0, ...Object.keys(OLD_AGE_GROUPS));
  return order.filter((k) => keys.includes(k));
};

/** For an editor: old keys become the group that replaced them ("Kishors/Kishoris"), in age order, no repeats. */
export const currentAgeKeys = (keys) => {
  const mapped = keys.map((k) => (OLD_AGE_GROUPS[k] ? 'Kishors/Kishoris' : k));
  return AGE_GROUPS.map((g) => g.key).filter((k) => mapped.includes(k));
};
