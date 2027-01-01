import test from "node:test";
import assert from "node:assert/strict";
import { nightTheme } from "../client/src/stage-theme";
import { theatreTheme } from "../client/src/mui-theme";

test("自动主题保留夜景大厅并根据显示中的对局阶段调整", () => {
  for (const phase of ["lobby","ready","night","day","tie","finished"]) {
    assert.equal(nightTheme("auto",phase), ["lobby","night"].includes(phase));
    assert.equal(nightTheme("light",phase), false);
    assert.equal(nightTheme("dark",phase), true);
  }
});

test("悬浮提示和通知使用当前主题的同一底色与字色", () => {
  for (const dark of [true,false]) {
    const theme = theatreTheme(dark);
    const alert = theme.components?.MuiAlert?.styleOverrides?.root;
    const tooltip = theme.components?.MuiTooltip?.styleOverrides?.tooltip;
    assert.equal(theme.palette.mode, dark ? "dark" : "light");
    for (const style of [alert,tooltip]) {
      assert.ok(style && typeof style === "object");
      assert.equal(Reflect.get(style,"color"), dark ? "#fff1d6" : "#202c44");
      assert.equal(Reflect.get(style,"backgroundColor"), dark ? "#162641" : "#fff5e1");
    }
  }
});

test("日夜弹窗按偏好使用完整过渡、简短淡入淡出或立即开合", () => {
  for (const dark of [true, false]) {
    const full = theatreTheme(dark);
    const simple = theatreTheme(dark, "simple");
    const off = theatreTheme(dark, "off");
    assert.equal(full.motion.reducedMotion, "system");
    assert.equal(simple.motion.reducedMotion, "system");
    assert.equal(off.motion.reducedMotion, "always");
    assert.deepEqual(full.components?.MuiDialog?.defaultProps?.transitionDuration, { enter: 420, exit: 230 });
    assert.deepEqual(simple.components?.MuiDialog?.defaultProps?.transitionDuration, { enter: 140, exit: 100 });
    assert.equal(off.components?.MuiDialog?.defaultProps?.transitionDuration, 0);
    // V2 keeps the approved motion rhythm without altering legacy fallback.
    assert.deepEqual(theatreTheme(dark, "full", true).components?.MuiDialog?.defaultProps?.transitionDuration, { enter: 460, exit: 280 });
    assert.deepEqual(theatreTheme(dark, "simple", true).components?.MuiDialog?.defaultProps?.transitionDuration, { enter: 200, exit: 140 });
    assert.equal(theatreTheme(dark, "off", true).components?.MuiDialog?.defaultProps?.transitionDuration, 0);
  }
});
