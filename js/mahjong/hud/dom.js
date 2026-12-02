/** 很小的DOM工具，不依赖规则或场景。所有用户文本使用textContent。 */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}
export function button(text, onClick, className = '') {
  const node = el('button', `mj-button ${className}`, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}
export function faceName(face) {
  if (!face) return '';
  return face[1] === 'z'
    ? ['东', '南', '西', '北', '白', '发', '中'][+face[0] - 1]
    : `${face[0] === '0' ? '赤5' : face[0]}${{ m: '万', p: '筒', s: '索' }[face[1]]}`;
}
/*
 * 只转换显示文字，数值仍完全来自规则引擎。
 * 旧结算面板删除后暂无调用者，但新的结算演出要列役种名，保留这份映射，
 * 避免同一张表被重新抄一遍。
 */
export function yakuLabel(name) {
  const names = {
    ダブル立直: '两立直',
    一発: '一发',
    河底撈魚: '河底捞鱼',
    嶺上開花: '岭上开花',
    槍槓: '抢杠',
    門前清自摸和: '门前清自摸和',
    海底摸月: '海底摸月',
    断幺九: '断幺九',
    一盃口: '一杯口',
    二盃口: '二杯口',
    三色同順: '三色同顺',
    三色同刻: '三色同刻',
    一気通貫: '一气通贯',
    混全帯幺九: '混全带幺九',
    純全帯幺九: '纯全带幺九',
    七対子: '七对子',
    対々和: '对对和',
    三暗刻: '三暗刻',
    三槓子: '三杠子',
    四槓子: '四杠子',
    小三元: '小三元',
    混一色: '混一色',
    清一色: '清一色',
    混老頭: '混老头',
    清老頭: '清老头',
    国士無双: '国士无双',
    国士無双十三面: '国士无双十三面听',
    四暗刻単騎: '四暗刻单骑',
    緑一色: '绿一色',
    純正九蓮宝燈: '纯正九莲宝灯',
    九蓮宝燈: '九莲宝灯',
    ドラ: '宝牌',
    赤ドラ: '赤宝牌',
    裏ドラ: '里宝牌',
  };
  if (name.startsWith('翻牌 ')) return name.replace('翻牌', '役牌').replace('發', '发');
  return (
    names[name] ??
    name
      .replace('場風', '场风')
      .replace('自風', '自风')
      .replace('東', '东')
      .replace('南', '南')
      .replace('西', '西')
      .replace('北', '北')
      .replace('發', '发')
  );
}
