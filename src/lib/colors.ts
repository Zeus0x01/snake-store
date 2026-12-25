const COLOR_NAMES: Record<string, string> = {
  '#242424': 'أسود',
  '#101010': 'أسود',
  '#111111': 'أسود',
  '#0a0a0a': 'أسود',
  '#3b0e19': 'برجندي',
  '#5c1a24': 'برجندي',
  '#5a0a1e': 'برجندي',
  '#241926': 'برجندي',
  '#4a1f24': 'برجندي غامق',
  '#bfbbbc': 'رمادي فاتح',
  '#4e332c': 'بني',
  '#1b1f2a': 'برجندي',
  '#b9b9b9': 'رمادي فاتح',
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
