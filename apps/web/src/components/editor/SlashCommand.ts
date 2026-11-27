import { Extension, type Editor, type Range } from "@tiptap/core";
import {
  Suggestion,
  type SuggestionProps,
} from "@tiptap/suggestion";

type SlashCommandItem = {
  label: string;
  description: string;
  execute: (editor: Editor, range: Range) => void;
};

const COMMANDS: SlashCommandItem[] = [
  {
    label: "Text",
    description: "Start a plain text paragraph",
    execute: (editor, range) =>
      editor.chain().focus().deleteRange(range).setParagraph().run(),
  },
  {
    label: "Heading 1",
    description: "Large section heading",
    execute: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run(),
  },
  {
    label: "Heading 2",
    description: "Medium section heading",
    execute: (editor, range) =>
      editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run(),
  },
  {
    label: "Bulleted list",
    description: "Create a bulleted list",
    execute: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleBulletList().run(),
  },
  {
    label: "Numbered list",
    description: "Create a numbered list",
    execute: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
  },
  {
    label: "Code block",
    description: "Insert a formatted code block",
    execute: (editor, range) =>
      editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
  },
];

type SlashSuggestionProps = SuggestionProps<SlashCommandItem, SlashCommandItem>;

function updateMenu(
  menu: HTMLDivElement,
  props: SlashSuggestionProps,
  selectedIndex: number,
  setSelectedIndex: (index: number) => void,
) {
  const matches = props.items;
  const activeIndex = selectedIndex < matches.length ? selectedIndex : 0;
  if (activeIndex !== selectedIndex) setSelectedIndex(activeIndex);
  menu.replaceChildren();

  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "slash-command-empty";
    empty.textContent = "No matching commands";
    menu.append(empty);
    return matches;
  }

  matches.forEach((item, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "slash-command-item";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(index === activeIndex));
    button.addEventListener("mouseenter", () => setSelectedIndex(index));
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => props.command(item));

    const label = document.createElement("span");
    label.className = "slash-command-label";
    label.textContent = item.label;
    const description = document.createElement("span");
    description.className = "slash-command-description";
    description.textContent = item.description;
    button.append(label, description);
    menu.append(button);
  });
  return matches;
}

export const SlashCommand = Extension.create({
  name: "slashCommand",

  addProseMirrorPlugins() {
    return [
      Suggestion<SlashCommandItem, SlashCommandItem>({
        editor: this.editor,
        char: "/",
        decorationClass: "slash-command-trigger",
        items: ({ query }) => COMMANDS.filter((item) =>
          item.label.toLowerCase().includes(query.toLowerCase()),
        ),
        command: ({ editor, range, props }) => props.execute(editor, range),
        render: () => {
          let menu: HTMLDivElement | null = null;
          let unmount: (() => void) | null = null;
          let selectedIndex = 0;
          let currentProps: SlashSuggestionProps | null = null;
          let matches: SlashCommandItem[] = [];

          const setSelectedIndex = (index: number) => {
            selectedIndex = index;
            menu?.querySelectorAll(".slash-command-item").forEach((item, i) => {
              item.setAttribute("aria-selected", String(i === index));
            });
          };

          const showMenu = (props: SlashSuggestionProps) => {
            currentProps = props;
            if (!menu) {
              menu = document.createElement("div");
              menu.className = "slash-command-menu";
              menu.setAttribute("role", "listbox");
              unmount = props.mount(menu);
            }
            matches = updateMenu(
              menu,
              props,
              selectedIndex,
              setSelectedIndex,
            );
          };

          return {
            onStart: showMenu,
            onUpdate: showMenu,
            onExit: () => {
              unmount?.();
              unmount = null;
              menu = null;
              currentProps = null;
              selectedIndex = 0;
            },
            onKeyDown: ({ event }) => {
              if (!menu || matches.length === 0) return false;
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setSelectedIndex((selectedIndex + 1) % matches.length);
                return true;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setSelectedIndex(
                  (selectedIndex - 1 + matches.length) % matches.length,
                );
                return true;
              }
              if (event.key === "Enter") {
                event.preventDefault();
                currentProps?.command(matches[selectedIndex]);
                return true;
              }
              return false;
            },
          };
        },
      }),
    ];
  },
});
