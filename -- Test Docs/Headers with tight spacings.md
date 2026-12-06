# Tight Headers Tests

> [!info] Test
> Steps :
> 
> 1. H2 header
> 2. Shift + Enter
> 3. Paragraph 1
> 4. Enter
> 5. Paragraph 2
> 6. Round trip Source ⇒ Visual.

## Header 1
Paragraph 1

Paragraph 2

> [!success]
> After a round trip to Source mode, the formatting was preserved.
> 
> ```
> ## Header
> Paragraph 1
> 
> Paragraph 2
> ```
> 
> Minor issue : it trips the linter, so MD022 should be allowed for .mdbbcode.

---

> [!info] Test
> Steps :
> 
> 1. H2 header, centered
> 2. Shift + Enter
> 3. Paragraph 1
> 4. Enter
> 5. Paragraph 2
> 6. Round trip Source ⇒ Visual.

<div style="text-align: center">

## Header 2

</div>

First paragraph, tight spacing.

Second Paragraph, normal spacing.

> [!error]
> After a round trip, the spacing was lost. Didn’t trip MD022.
> 
> ```
> <div style="text-align: center">
> 
> ## Test 2 : Tight Header, centered
> 
> </div>
> 
> First paragraph, tight spacing.
> 
> Second Paragraph, normal spacing.
> ```

---

> [!info] Test
> Steps :
> 
> 1. H2 header, centered
> 2. Shift + Enter
> 3. Paragraph 1 ⇒ Center
> 4. Enter
> 5. Paragraph 2
> 6. Round trip Source ⇒ Visual.

<div style="text-align: center">

## Header 3

</div>

<div style="text-align: center">

First paragraph, tight spacing, centered

</div>

Second Paragraph, normal spacing.

> [!error]
> After a round trip, the spacing was lost. Didn’t trip MD022.
>
> ```
> <div style="text-align: center">
> 
> ## Header
> 
> </div>
> 
> <div style="text-align: center">
> 
> First paragraph, tight spacing, centered
> 
> </div>
> 
> Second Paragraph, normal spacing.
> ```
