import { test } from "node:test";
import assert from "node:assert/strict";
import { emphasizeParts, mentionedIds, splitMentions } from "../client/src/speech-mark";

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

test("seat mentions match names and seat numbers without eating longer seats", () => {
  const seats = [
    { id: "p4", aliases: ["4号玩家", "4号", "04号", "卢克"] },
    { id: "p11", aliases: ["11号玩家", "11号", "艾伦"] },
  ];
  assert.deepEqual(splitMentions("我觉得4号玩家和卢克，还有14号、11号。", seats), [
    { kind: "text", text: "我觉得" },
    { kind: "mention", text: "4号玩家", id: "p4" },
    { kind: "text", text: "和" },
    { kind: "mention", text: "卢克", id: "p4" },
    { kind: "text", text: "，还有14号、" },
    { kind: "mention", text: "11号", id: "p11" },
    { kind: "text", text: "。" },
  ]);
  assert.deepEqual(mentionedIds("艾伦说04号", seats), ["p11", "p4"]);
});
