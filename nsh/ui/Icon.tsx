import { Image, token } from "nsh";
import type { Tokens } from "nsh";
import arrowUpRight from "../assets/icons/arrow-up-right.svg";
import bookOpenCheck from "../assets/icons/book-open-check.svg";
import fileText from "../assets/icons/file-text.svg";
import library from "../assets/icons/library.svg";
import lockKeyhole from "../assets/icons/lock-keyhole.svg";
import plus from "../assets/icons/plus.svg";
import search from "../assets/icons/search.svg";
import settings from "../assets/icons/settings.svg";
import upload from "../assets/icons/upload.svg";

const icons = { arrowUpRight, bookOpenCheck, fileText, library, lockKeyhole, plus, search, settings, upload };

export type IconName = keyof typeof icons;
type ColorToken = { [K in keyof Tokens]: Tokens[K] extends string ? K : never }[keyof Tokens];

/** 单色线性图标，颜色取语义色 token，随浅深色切换。 */
export function Icon(props: { name: IconName; size: number; color: ColorToken }) {
  return <Image src={icons[props.name]} style={{ width: props.size, height: props.size, tintColor: token(props.color) }} />;
}
