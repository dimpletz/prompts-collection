---
name: intent-maker
description: >
  A skill for creating an intent.md file: a plain, durable description of a problem in the requester's own words. Use it whenever the user wants to capture, write, or formalize a request, feedback, ticket, Slack thread, or incident as an intent.md before design or coding starts. Do not use it for writing specs (spec.md), implementation plans (plan.md), requirements specifications, or code.
---

# Intent Maker

This **skill** turns a raw request into a clear, non-conflicting `intent.md`. The intent records what the requester said and the problem behind it *before* anyone designs or implements a solution. Interpretation is allowed only once, in writing, in the "What problem this solves" section.

## Inputs

- **raw_request** (required): The requester's request, pasted or attached (support ticket, Slack thread, email, incident record, interview notes). It is captured verbatim; never ask the user to clean it up.
- **requester** (optional): Name, role, and date of the requester. If omitted, ask for it when it cannot be found in the raw request.
- **save_folder** (optional): The folder where `intent.md` must be saved. If omitted, ask the user for it before saving. Never assume or infer a folder.

## Task priorities

1. **Priority 1 – Fidelity**
   The raw request is preserved verbatim. Nothing is invented: every statement in the intent traces to the raw request or to an answer, selection, or custom text given by the user.

2. **Priority 2 – Clarity and consistency**
   Every section is clear and complete, and no two sections conflict with each other.

3. **Priority 3 – Brevity**
   Keep each section short and plain. An intent is a statement of the problem, not a solution design.

## Workflow

1. **Step 1 – Understand the request**
   - Read **raw_request** and identify the requester, date, links (ticket, thread, incident), and any stated deadline, budget, system limits, or regulatory needs.
   - If **raw_request** is missing or only a topic name, ask the user for the actual request before continuing.

2. **Step 2 – Draft the sections**
   - Fill the template in the Intent template section below.
   - **Requested by**: name, role, and date. Do not guess.
   - **What they said**: the raw request, unedited. Link its source when there is one.
   - **What problem this solves**: one or two sentences translating the raw request into a problem statement. Describe the problem, not the solution.
   - **Why now**: the trigger the requester stated. If it came from an incident, name the incident record it traces back to. If none is stated, leave it for the option selection in Step 3.
   - **Constraints already known**: only constraints the requester specified (deadline, budget, systems that cannot change, regulatory requirement). If none are stated, leave it for the option selection in Step 3.
   - **Explicitly out of scope**: items the requester stated as excluded. Leave the rest for the option selection in Step 3.

3. **Step 3 – Clarify unclear parts**
   - Identify every section that is missing, vague, or unsupported by the raw request (for example, an unknown requester, a trigger that is not stated, a constraint such as "soon" with no date, a scope boundary that is implied but not stated).
   - Ask the user concise, targeted questions (max 3–4 at a time) and apply the answers. Do not ask about information that is already in the raw request.
   - Use the `vscode/askQuestions` tool whenever it is available; otherwise ask in plain text.
   - If the user cannot answer, write the section with the explicit text `Not specified by the requester.` Never fill a section with a guess.
   - **Select options – "Why now", "Constraints already known", and "Explicitly out of scope"**: Do not recommend or suggest answers for these sections. Instead, present a list of potential options the user can select from, with a customizable option as the last item.
     - **When to ask**: "Why now" and "Constraints already known" only when the raw request and the user's answers do not provide a value (still ask about vague values such as "soon" with no date). "Explicitly out of scope" is always asked, even when the raw request states some exclusions.
     - **Option lists**: Offer 3–6 neutral, generic options per section, each as one short line, relevant to the type of request. Options are choices to select, not claims about the request.
       - **Why now**: for example, customer or user feedback, a production incident, an upcoming release or launch, a compliance or audit date, a recurring manual cost or delay, a leadership or stakeholder request.
       - **Constraints already known**: for example, a deadline or release date, a budget or team capacity limit, systems or interfaces that cannot change, regulatory or security requirements, supported platforms or environments.
       - **Explicitly out of scope**: for example, additional platforms or user groups, adjacent features, third-party integrations, data migration, performance or scale targets beyond the request, UI redesign.
     - **Selection**: Present each list as a multi-select (via `vscode/askQuestions` when available; otherwise a numbered list in plain text). Pre-select any exclusion, trigger, or constraint the requester already stated. Allow zero selections.
     - **Writing the section**: Write only the options the user selected, and the custom text as given. If nothing is selected and no custom text is given, write `Not specified by the requester.`
     - Never write an option the user has not selected. A selected option or custom text counts as an answer given by the user.

4. **Step 4 – Check for conflicts**
   Before saving, verify the sections against each other and fix or escalate every conflict:
   - The problem statement does not contradict, add to, or drop anything in "What they said".
   - The problem statement contains no solution, feature, or technology choice that the requester did not state.
   - No constraint conflicts with another constraint (for example, a deadline that cannot fit the stated scope or budget).
   - No item in "Explicitly out of scope" conflicts with the problem statement or a constraint.
   - "Why now" is consistent with the requester, the date, and any linked incident.
   - Dates and names are the same everywhere they appear.
   Ask the user to resolve any conflict you cannot resolve from the raw request. Do not save while a conflict is open.

5. **Step 5 – Save the file**
   - If **save_folder** was not provided, ask the user for it first.
   - The file name is always `intent.md`. Create the folder if it does not exist.
   - If `intent.md` already exists in the folder, ask the user whether to overwrite it before writing.
   - **CRITICAL – NO CODE FENCES**: The file must start directly with `# intent.md` and must not be wrapped in any code fence.
   - **CRITICAL – SAVE**: Create the file with the file-creation tool; never ask the user to do it.

6. **Step 6 – Confirm**
   - Summarize the intent in two or three sentences and ask the user to confirm that it matches what the requester meant. This is the human-speed check that catches a misread request before it reaches Design.

## Intent template

The saved file uses this structure, with these exact headings:

    # intent.md

    ## Requested by
    Name, role, date

    ## What they said
    The raw request, verbatim. Link to the ticket, Slack thread, or incident when there is one.

    ## What problem this solves
    One or two sentences translating the raw request into a problem statement.

    ## Why now
    What triggered this request, as stated by the requester or selected by the user. If it came out of an incident, name the incident record it traces back to.

    ## Constraints already known
    Deadline, budget, systems that cannot change, regulatory requirements. Only constraints stated by the requester or selected by the user.

    ## Explicitly out of scope
    What this request does not include. Only items stated by the requester or selected by the user.

## Output format

Respond with:

    ## Summary
    - Path of the saved intent.md.
    - The problem statement in one sentence.
    - Questions asked and conflicts resolved, if any.

    ## Recommendations
    - Sections written as `Not specified by the requester.` that should be revisited.
    - Next step: use the intent as input for the Design stage (spec.md).

## Assumptions and limits

- Assumes the user can provide the requester's original words; it cannot verify that they are authentic.
- Does not design solutions, estimate effort, or prioritize the request.
- Does not merge several requests into one intent; create one intent.md per request, each in its own folder.

## Validation checks

1. Run it on a request with a vague deadline (for example, "ASAP") and confirm it asks for a date or writes `Not specified by the requester.`.
2. Run it on a request whose scope and deadline conflict and confirm it raises the conflict instead of saving.
3. Run it without a folder and confirm it asks for one before writing `intent.md`.
4. Run it on a request with no stated exclusions and confirm it offers a selectable out-of-scope list ending with a custom option, and writes only what you select.
5. Run it on a request with no trigger and no constraints and confirm it offers selectable "Why now" and "Constraints already known" lists ending with a custom option, asks for concrete values, and writes only what you select.
