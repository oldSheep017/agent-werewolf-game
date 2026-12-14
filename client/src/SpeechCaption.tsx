import { useLayoutEffect, useRef, useState } from "react";
import { Emphasized, type SeatMention } from "./speech-mark";
import { naturalSeats } from "./viewpoint";
import type { Monologue } from "../../server/engine";
import { AsideLine } from "./Monologues";
import { Avatar, agentLabel } from "./Avatar";
import { bustFor, speechExpression } from "./portraits";
import type { View } from "./view-types";

type Props = {
  player: View["players"][number];
  index: number;
  line?: Monologue;
  speech: { kind: string; text: string; live: boolean; previous: boolean };
  replay: boolean;
  showArt?: boolean;
  seats: SeatMention[];
  onSelect: (id: string) => void;
};

export function SpeechCaption({ player, index, line, speech, replay, seats, onSelect, showArt = true }: Props) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const face = player.portrait ?? player.name;
  const expression = speechExpression(speech.previous);
  const { url: bust, flip } = bustFor(face, expression);
  const showBust = showArt && bust && bust !== failedUrl;
  const farewell = speech.kind === "lastWords";
  const action = farewell ? "遗言" : speech.kind === "wolfDiscuss" ? "狼人私聊" : "发言";
  const status = speech.previous ? "刚才" : replay ? "回放" : "正在";
  return (
    <section className={"speech-caption" + (showBust ? " has-bust" : "") + (farewell ? " is-farewell" : "")} aria-label="发言字幕">
      <button type="button" onClick={() => onSelect(player.id)} aria-label={player.name + "的身份卡与记录"}>
        {showBust ? (
          <img key={bust} src={bust} alt="" draggable={false} onError={() => setFailedUrl(bust)}
            className={flip ? "face-right" : undefined} />
        ) : (
          <Avatar name={face} expression={expression} agent={player.agent} index={index} color={player.color} />
        )}
      </button>
      <div>
        <header>
          <strong>{String(player.seat ?? index + 1).padStart(2, "0")} · {player.name}</strong>
          <span>{status}{action}</span>
          <small>{agentLabel(player, index)}</small>
        </header>
        <RevealedSpeech key={replay ? speech.text : "live"} text={speech.text} live={speech.live} seats={seats} />
        {line && <AsideLine line={line} />}
      </div>
    </section>
  );
}

// The session owns the display clock so a fast model cannot advance the turn early.
function RevealedSpeech({ text, live, seats }: { text: string; live: boolean; seats?: SeatMention[] }) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const el = paragraph.current;
    if (el && live && follow.current) el.scrollTop = el.scrollHeight;
  }, [text, live]);
  return (
    <p ref={paragraph} tabIndex={0} aria-live={live ? "off" : "polite"}
      onScroll={({ currentTarget: el }) => {
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}>
      <Emphasized text={naturalSeats(text)} seats={seats} />
      {live && <i className="stream-caret" aria-hidden="true" />}
    </p>
  );
}
