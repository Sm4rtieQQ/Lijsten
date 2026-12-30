import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

import { StorageFullError } from "../lib/storage";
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

  describe("volle opslag (LST-0071)", () => {
    async function failOnce() {
      const save = vi.fn((): boolean => true);
      save.mockImplementationOnce(() => {
        throw new StorageFullError(null);
      });
      const w = setup(save);
      const input = w.get<HTMLInputElement>(INPUT);
      // Niet `setValue`: dat vuurt zelf ook al `change`.
      input.element.value = "Markt";
      await input.trigger("input");
      await input.trigger("change");
      expect(w.find('[role="alert"]').exists()).toBe(true);
      expect(input.attributes("aria-invalid")).toBe("true");
      return { w, input, save };
    }

    it("een nieuwe titel van buiten haalt de getypte naam niet weg", async () => {
      const { w, input } = await failOnce();
      await w.setProps({ title: "Werk" });
      expect(input.element.value).toBe("Markt");
      expect(w.find('[role="alert"]').exists()).toBe(true);
    });

    it("Enter probeert dezelfde naam nog eens", async () => {
      const { w, input, save } = await failOnce();
      await input.trigger("keydown", { key: "Enter" });
      expect(save).toHaveBeenCalledTimes(2);
      expect(save).toHaveBeenLastCalledWith("Markt");
      expect(w.find('[role="alert"]').exists()).toBe(false);
      expect(input.element.value).toBe("Markt");
    });

    it("typen en weer weghalen: bij blur probeert het veld het opnieuw", async () => {
      const { w, input, save } = await failOnce();
      for (const text of ["Markten", "Markt"]) {
        input.element.value = text;
        await input.trigger("input");
      }
      expect(w.find('[role="alert"]').exists()).toBe(false);

      // De browser vuurt geen `change`: de tekst is weer die van daarvoor.
      await input.trigger("blur");

      expect(save).toHaveBeenCalledTimes(2);
      expect(save).toHaveBeenLastCalledWith("Markt");

      // Bewaard: een volgende blur stuurt niets meer.
      await input.trigger("blur");
      expect(save).toHaveBeenCalledTimes(2);
    });
  });
});
