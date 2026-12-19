import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

import EditableTitle from "./EditableTitle.vue";

const INPUT = 'input[aria-label="Naam"]';

function setup(save: (title: string) => boolean) {
  return mount(EditableTitle, {
    props: { title: "Boodschappen", label: "Naam", save },
  });
}

describe("EditableTitle — titel als invoerveld (LST-0065)", () => {
  it("toont de titel en slaat bij change de nieuwe naam op", async () => {
    const save = vi.fn(() => true);
    const w = setup(save);
    const input = w.get<HTMLInputElement>(INPUT);
    expect(input.element.value).toBe("Boodschappen");
    input.element.value = "Markt";
    await input.trigger("input");
    await input.trigger("change");
    expect(save).toHaveBeenCalledWith("Markt");
    expect(input.element.value).toBe("Markt");
  });

  it("een geweigerde naam zet de oude titel terug", async () => {
    const w = setup(() => false);
    const input = w.get<HTMLInputElement>(INPUT);
    input.element.value = "   ";
    await input.trigger("input");
    await input.trigger("change");
    expect(input.element.value).toBe("Boodschappen");
  });

  it("volgt een nieuwe titel van buiten, en de lettergrootte volgt het veld", async () => {
    const w = setup(() => true);
    await w.setProps({ title: "Werk" });
    const input = w.get<HTMLInputElement>(INPUT);
    expect(input.element.value).toBe("Werk");
    const before = input.attributes("data-title-size");
    input.element.value = "x".repeat(40);
    await input.trigger("input");
    expect(input.attributes("data-title-size")).not.toBe(before);
  });
});
