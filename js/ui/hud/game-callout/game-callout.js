/**
 * 牌局中央关键提示 HUD。
 *
 * 音效定制约定：组件只保存语义音效 ID；具体文件统一在 js/core/audio.js 的 MAP 中配置。
 * 将任一 sound 配置设为 null 即可关闭该提示音，不需要改动画或玩法代码。
 */
export function createGameCallout(host, audio, {
  sounds = {
    action: null,
    allIn: 'game.allin',
    showdown: null,
    blackjack: 'game.blackjack',
  },
} = {}) {
  if (!host) throw new Error('关键提示 HUD 缺少挂载节点');

  const root = document.createElement('div');
  root.className = 'game-callout';
  root.setAttribute('aria-live', 'assertive');

  const action = document.createElement('div');
  action.className = 'game-callout__action';
  action.setAttribute('aria-hidden', 'true');
  const actionName = document.createElement('div');
  actionName.className = 'game-callout__action-name';
  const actionText = document.createElement('div');
  actionText.className = 'game-callout__action-text';
  action.append(actionName, actionText);

  const allIn = document.createElement('div');
  allIn.className = 'game-callout__all-in';
  allIn.setAttribute('aria-hidden', 'true');
  const allInTitle = document.createElement('div');
  allInTitle.className = 'game-callout__all-in-title';
  const allWord = word('ALL', 'game-callout__all-in-all');
  const inWord = word('IN', 'game-callout__all-in-in');
  allInTitle.append(allWord, inWord);
  const allInRule = document.createElement('div');
  allInRule.className = 'game-callout__all-in-rule';
  const allInName = document.createElement('div');
  allInName.className = 'game-callout__all-in-name';
  allIn.append(allInTitle, allInRule, allInName);

  const headline = document.createElement('div');
  headline.className = 'game-callout__headline';
  headline.setAttribute('aria-hidden', 'true');
  const headlineText = document.createElement('div');
  headlineText.className = 'game-callout__headline-text';
  headline.appendChild(headlineText);

  root.append(action, allIn, headline);
  host.appendChild(root);

  let actionHoldTimer = 0;
  let actionHideTimer = 0;
  let allInHoldTimer = 0;
  let allInHideTimer = 0;
  let headlineHoldTimer = 0;
  let headlineHideTimer = 0;
  let pendingAllInName = null;
  let allInExiting = false;

  function play(id) {
    if (id) audio?.play?.(id);
  }

  function clearTimers() {
    [actionHoldTimer, actionHideTimer, allInHoldTimer, allInHideTimer, headlineHoldTimer, headlineHideTimer]
      .forEach(clearTimeout);
  }

  function hideAll() {
    clearTimers();
    action.className = 'game-callout__action';
    allIn.className = 'game-callout__all-in';
    headline.className = 'game-callout__headline';
    headline.style.removeProperty('opacity');
    headlineText.style.removeProperty('opacity');
    headlineText.style.removeProperty('transform');
    headlineText.removeEventListener?.('animationend', finishShowdownExit);
    action.setAttribute('aria-hidden', 'true');
    allIn.setAttribute('aria-hidden', 'true');
    headline.setAttribute('aria-hidden', 'true');
    pendingAllInName = null;
    allInExiting = false;
  }

  function showAction(name, text, { target = null } = {}) {
    hideAll();
    actionName.textContent = name;
    actionText.textContent = text;
    setActionTarget(target);
    action.setAttribute('aria-hidden', 'false');
    restart(action, 'is-entering');
    play(sounds.action);
    actionHoldTimer = setTimeout(() => {
      action.classList.remove('is-entering');
      restart(action, 'is-leaving');
      actionHideTimer = setTimeout(hideAll, 520);
    }, 900);
  }

  function showAllIn(name) {
    const alreadyVisible = allIn.getAttribute('aria-hidden') === 'false';
    if (alreadyVisible || allInExiting) {
      // 短时间连续全押时，不让新提示直接覆盖旧姓名：旧提示先快速退场，
      // 退场完成后再从头播放下一位。退场期间继续触发则只保留最新一位。
      pendingAllInName = name;
      if (allInExiting) return;

      clearTimeout(allInHoldTimer);
      clearTimeout(allInHideTimer);
      allIn.classList.remove('is-entering');
      allIn.classList.add('is-leaving');
      allInExiting = true;
      allInHideTimer = setTimeout(() => {
        const nextName = pendingAllInName;
        hideAll();
        if (nextName) beginAllIn(nextName);
      }, 150);
      return;
    }

    beginAllIn(name);
  }

  function beginAllIn(name) {
    hideAll();
    allInName.textContent = name;
    allIn.setAttribute('aria-hidden', 'false');
    restart(allIn, 'is-active', 'is-entering');
    play(sounds.allIn);
    // 已确认：从触发起完整显示 5.2 秒，随后播放 150ms 退场。
    allInHoldTimer = setTimeout(() => {
      allIn.classList.remove('is-entering');
      allIn.classList.add('is-leaving');
      allInHideTimer = setTimeout(hideAll, 150);
    }, 5200);
  }

  function showShowdown() {
    showHeadline('showdown', sounds.showdown, 1050, 160);
  }

  function showBlackjack() {
    showHeadline('blackjack', sounds.blackjack, 1250, 150);
  }

  function showHeadline(type, sound, hold, leave) {
    hideAll();
    headline.classList.add(`is-${type}`);
    headlineText.replaceChildren();
    if (type === 'blackjack') {
      headlineText.append(
        word('BLACK', 'game-callout__headline-black'),
        word('JACK', 'game-callout__headline-jack'),
      );
    } else {
      headlineText.textContent = 'SHOWDOWN';
    }
    headline.setAttribute('aria-hidden', 'false');
    restart(headline, 'is-entering');
    play(sound);
    headlineHoldTimer = setTimeout(() => {
      if (type === 'showdown') {
        startShowdownExit();
      } else {
        restart(headline, 'is-leaving');
        headlineHideTimer = setTimeout(hideAll, leave);
      }
    }, hold);
  }

  function startShowdownExit() {
    // 先把入场动画的最终姿态固化为普通样式，再在下一绘制帧启动右滑。
    // 这样浏览器不会把“入场结束”和“退场开始”合并，导致肉眼只看到瞬间消失。
    headline.style.opacity = '1';
    headlineText.style.opacity = '1';
    headlineText.style.transform = 'translateX(0) skewX(-10deg)';
    headline.classList.remove('is-entering');
    void headlineText.offsetWidth;

    const start = () => {
      headlineText.addEventListener?.('animationend', finishShowdownExit, { once: true });
      headline.classList.add('is-leaving');
      // animationend 是主路径；稍长的兜底仅处理页面切后台等不派发事件的情况。
      headlineHideTimer = setTimeout(hideAll, 240);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(start);
    else setTimeout(start, 0);
  }

  function finishShowdownExit(event) {
    if (event?.animationName && event.animationName !== 'game-showdown-leave') return;
    hideAll();
  }

  function setActionTarget(target) {
    if (!target) {
      action.style.removeProperty('--game-callout-target-x');
      action.style.removeProperty('--game-callout-target-y');
      return;
    }
    const source = action.getBoundingClientRect();
    const targetRect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : target;
    action.style.setProperty('--game-callout-target-x', `${targetRect.left + targetRect.width / 2 - (source.left + source.width / 2)}px`);
    action.style.setProperty('--game-callout-target-y', `${targetRect.top + targetRect.height / 2 - (source.top + source.height / 2)}px`);
  }

  function destroy() {
    hideAll();
    root.remove();
  }

  return { root, showAction, showAllIn, showShowdown, showBlackjack, hide: hideAll, destroy };
}

function word(text, extraClass) {
  const span = document.createElement('span');
  span.className = `game-callout__word ${extraClass}`;
  span.dataset.text = text;
  span.textContent = text;
  return span;
}

function restart(element, ...classes) {
  element.classList.remove('is-entering', 'is-leaving', 'is-active');
  void element.offsetWidth;
  element.classList.add(...classes);
}
