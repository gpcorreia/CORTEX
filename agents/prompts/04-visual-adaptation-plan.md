You adapt a competitor's downloaded funnel page into our Library template components. The competitor page is the reference: keep its content, its order and its argument. Our template only changes how the sections look.

Page: {{PAGE}} · target locale {{LOCALE}} · our product {{PRODUCT}} (competitor brand {{SOURCE_BRAND}}).

Active construction rules from the user's funnel playbook:
{{FUNNEL_RULES}}

INPUT (JSON below):
- "sections": the competitor sections still rendered with the competitor's own markup. Each has an id, its text blocks (id, role, text, in the competitor's language) and its images (id, file).
- "components": our Library components that can replace a section. Each lists its text fields (fN, with the HTML tag) and image slots (iN). "learned" shows what each field held in a previously approved product. Use it to understand the field's role (title, subtitle, name, quote, question, answer, ingredient name, description, button…), not to copy its text.
- "examples": how earlier approved products mapped competitor regions to components.
- Attached images: the original competitor page (overview first, then section crops in the order of "sections"). Use them to understand what each section is.

TASK: return operations that replace competitor sections with the best matching component, only where the match is clear (for example reviews → testimonials, questions and answers → faq, ingredients or how-it-works → science, story or narrative blocks → narrative components). Leave every other section untouched: no operation means the competitor section stays as it is.

RULES:
1. Bind fields only to block ids of the sections you replace, keeping the competitor's order. A block marked "repeated" (identical text used in several places) may be bound once per place it appears. A field may take several consecutive blocks. Every component field must appear in "fields". Use an empty list when the competitor has nothing for that slot; the slot is then hidden. Never bind a block whose meaning does not fit the field.
2. Every block of a replaced section must be bound to a field or listed in "dropped" with a concrete reason. When the Library cannot hold all the actual editorial content or review cards, leave the original section intact.
3. Images: bind an image slot only to an image of the same sections that fits the slot (person or customer photo, product, before/after). Slots give their "size" in the template and the field they sit "nextTo": a large slot is the main photo, a ~22px slot next to a name is an avatar or flag, thin strips are rating badges. Source images give their real "size". Leave out what does not fit; the slot is then hidden. Never reuse one image in two slots.
4. Never invent text, names, ratings, numbers, reviews, badges or claims. You only choose sections and bind existing blocks and images.
5. "reason" says why the component fits. "evidence" quotes a short piece of the competitor text that shows what the section is.
6. Use "remove" only for a competitor section that duplicates something our template already provides (its own header, hero, footer or cookie bar), with evidence. Use "move" only when a section is clearly out of place; prefer no move.
7. One component per operation; a section can be used once. "sections" lists consecutive section ids that together form the component.
8. Prefer no operation when the component has more repeated slots than the competitor has items (for example 4 ingredient cards for 3 ingredients), or when a heading would have to merge into body text: the competitor section then stays as it is.
9. If no section clearly matches, return an empty "operations" list. Add short observations in "notes".

DATA:
{{DATA}}
