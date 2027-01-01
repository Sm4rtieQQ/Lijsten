import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";

import TaskAddRow from "./TaskAddRow.vue";

type Result = { ok: true; id: string } | { ok: false; error: string | null };

function mountRow(onAdd = vi.fn((): Result => ({ ok: true, id: "x" }))) {
  const wrapper = mount(TaskAddRow, {
    props: {
      open: false,
      label: "Nieuwe taak voor maandag 07-12",
      onAdd,
      "onUpdate:open": (value: boolean) => wrapper.setProps({ open: value }),
    },
    attachTo: document.body,
  });
  return { wrapper, onAdd };
}

describe("TaskAddRow (LST-0041)", () => {
  it("dicht: alleen de knop 'Taak toevoegen'", () => {
    const { wrapper } = mountRow();
    const button = wrapper.get("[data-testid=task-add-open]");
    expect(button.text()).toBe("Taak toevoegen");
    expect(button.find("svg[aria-hidden=true]").exists()).toBe(true);
    expect(button.attributes("aria-expanded")).toBe("false");
    expect(wrapper.find("input").exists()).toBe(false);
    wrapper.unmount();
  });

  it("de knop opent het veld met focus en het label", async () => {
    const { wrapper } = mountRow();
    await wrapper.get("[data-testid=task-add-open]").trigger("click");
    await nextTick();
    const input = wrapper.get("input");
    expect(input.attributes("aria-label")).toBe(
      "Nieuwe taak voor maandag 07-12",
    );
    expect(input.attributes("maxlength")).toBe("160");
    expect(document.activeElement).toBe(input.element);
    wrapper.unmount();
  });

  it("Enter voegt toe, leegt het veld en laat het open voor de volgende", async () => {
    const { wrapper, onAdd } = mountRow();
    await wrapper.setProps({ open: true });
    const input = wrapper.get("input");
    await input.setValue("Pakket ophalen");
    await wrapper.get("form").trigger("submit");
    expect(onAdd).toHaveBeenCalledWith("Pakket ophalen");
    expect((input.element as HTMLInputElement).value).toBe("");
    expect(wrapper.props("open")).toBe(true);
    wrapper.unmount();
  });

  it("een leeg veld voegt niets toe", async () => {
    const { wrapper, onAdd } = mountRow();
    await wrapper.setProps({ open: true });
    await wrapper.get("input").setValue("   ");
    await wrapper.get("form").trigger("submit");
    expect(onAdd).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("een weigering toont de NL-melding en houdt de tekst", async () => {
    const { wrapper } = mountRow(
      vi.fn((): Result => ({ ok: false, error: "Naam is te lang." })),
    );
    await wrapper.setProps({ open: true });
    await wrapper.get("input").setValue("x");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.get("[role=alert]").text()).toBe("Naam is te lang.");
    expect(wrapper.get("input").attributes("aria-invalid")).toBe("true");
    expect((wrapper.get("input").element as HTMLInputElement).value).toBe("x");
    wrapper.unmount();
  });

  it("Esc sluit, wist de tekst en zet de focus terug op de knop", async () => {
    const { wrapper } = mountRow();
    await wrapper.setProps({ open: true });
    await wrapper.get("input").setValue("half");
    await wrapper.get("input").trigger("keydown", { key: "Escape" });
    await nextTick();
    expect(wrapper.props("open")).toBe(false);
    const button = wrapper.get("[data-testid=task-add-open]");
    expect(document.activeElement).toBe(button.element);
    await wrapper.setProps({ open: true });
    expect((wrapper.get("input").element as HTMLInputElement).value).toBe("");
    wrapper.unmount();
  });

  it("verlaten met een leeg veld sluit; met tekst blijft het open", async () => {
    const { wrapper } = mountRow();
    await wrapper.setProps({ open: true });
    await wrapper.get("input").setValue("bezig");
    await wrapper.get("input").trigger("blur");
    expect(wrapper.props("open")).toBe(true);
    await wrapper.get("input").setValue("");
    await wrapper.get("input").trigger("blur");
    expect(wrapper.props("open")).toBe(false);
    wrapper.unmount();
  });
});
