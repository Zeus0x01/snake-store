const COLOR_NAMES: Record<string, string> = {
  '#242424': 'أسود',
  '#101010': 'أسود',
  '#0a0a0a': 'أسود',
  '#dad5c9': 'بون',
  '#edeae3': 'عاجي',
  '#e4dfd2': 'عاجي',
  '#f4f0e8': 'عاجي',
  '#8e8b84': 'رمادي',
  '#4a4a4a': 'رمادي غامق',
  '#4a4c46': 'رمادي دخان',
};

export function colorName(hex: string): string {
  if (!hex) return '';
  return COLOR_NAMES[hex.toLowerCase()] || hex;
}
