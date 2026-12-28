import type { PracticePainting } from "../../lib/practice";
import {
  isPublishDue,
  measurement,
  normalizePublishOn,
  scheduleHint,
  todayKey,
} from "../../lib/painting-edit";
import { $, maybe } from "../../lib/dom";
import { editorStatus as setStatus } from "../studio/common";
import type { FieldSet } from "../../lib/painting-save";

export interface Dims {
  widthIn: number | null;
  heightIn: number | null;
  depthIn: number | null;
}

export function readDims(): Dims {
  return {
    widthIn: measurement($("de-w").value),
    heightIn: measurement($("de-h").value),
    depthIn: measurement($("de-d").value),
  };
}

export function validSchedule(date: string): boolean {
  const field = maybe("de-publish-on");
  if (
    field?.validity.badInput ||
    (field?.value && !normalizePublishOn(field.value)) ||
    isPublishDue(date, todayKey())
  ) {
    setStatus(scheduleHint, true);
    return false;
  }
  return true;
}

export function readFields(): FieldSet | null {
  const title = $("de-title").value.trim();
  const price = Number($("de-price").value);
  // At least a cent: the price is saved to two decimals, and $0.00 fails
  // the content schema and the build.
  if (
    title === "" ||
    !(Number.isFinite(price) && Math.round(price * 100) >= 1)
  ) {
    setStatus("Title and a valid price are required.", true);
    return null;
  }
  // Number inputs also report "" during an incomplete entry such as "-".
  // Only an intentionally blank field should remove a saved measurement.
  for (const id of ["de-w", "de-h", "de-d"] as const) {
    const input = $(id);
    if (
      input.validity.badInput ||
      (input.value !== "" && measurement(input.value) === null)
    ) {
      setStatus("Enter a positive measurement or leave it blank.", true);
      input.focus();
      return null;
    }
  }
  return {
    title,
    price,
    alt: $("de-alt").value.trim(),
    description: $("de-desc").value.trim(),
    medium: $("de-medium").value.trim(),
    ...readDims(),
    sold: $("de-sold").checked,
    publishOn: normalizePublishOn(maybe("de-publish-on")?.value ?? ""),
  };
}

/** The practice overlay uses display strings for measurements. */
export function practicePainting(
  slug: string,
  fields: FieldSet,
  draft: boolean,
): PracticePainting {
  return {
    ...fields,
    slug,
    draft,
    widthIn: String(fields.widthIn ?? ""),
    heightIn: String(fields.heightIn ?? ""),
    depthIn: String(fields.depthIn ?? ""),
    publishOn: draft ? fields.publishOn : "",
  };
}
