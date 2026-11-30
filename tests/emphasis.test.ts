import { test } from "node:test";
import assert from "node:assert/strict";
import { emphasizeParts } from "../client/src/speech-mark";

test("speech emphasis keeps bold phrases and drops heading marks", () => {
  const parts = emphasizeParts("我觉得 **3号** 很跳。\n## 标题不该出现\n未闭合的 **重点");
  assert.deepEqual(parts, [
    { kind: "text", text: "我觉得 " },
    { kind: "em", text: "3号" },
    { kind: "text", text: " 很跳。\n标题不该出现\n未闭合的 **重点" },
  ]);
});

test("fullwidth asterisks are emphasis too", () => {
  const parts = emphasizeParts("场上＊＊没有守卫＊＊，＊＊女巫开了解药＊＊。");
  assert.deepEqual(parts, [
    { kind: "text", text: "场上" },
    { kind: "em", text: "没有守卫" },
    { kind: "text", text: "，" },
    { kind: "em", text: "女巫开了解药" },
    { kind: "text", text: "。" },
  ]);
});
