const ROLE_PRESETS = {
  '3p_hwb': { husband: '丈夫', wife: '妻子', single: '单男' },
  '4p_swap': { husbandA: '夫妻A夫', wifeA: '夫妻A妻', husbandB: '夫妻B夫', wifeB: '夫妻B妻' },
  '4p_hbb': { husband: '丈夫', wife: '妻子', singleA: '单男A', singleB: '单男B' },
};
if (typeof module === 'object') module.exports = ROLE_PRESETS;
