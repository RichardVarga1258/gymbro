# GYMBRO – moje váhy vo fitku

Webová aplikácia (PWA) do mobilu na zapisovanie váh na strojoch. **Funguje úplne offline**
a všetky dáta (stroje, fotky, série) sú uložené iba v tvojom telefóne. Nič sa neposiela na internet.

## Čo vie

- **Vlastné stroje s fotkou** – odfotíš stroj priamo v appke (alebo vyberieš z galérie), dáš mu názov,
  partiu (nohy, chrbát…), krok váhy (1 / 1,25 / 2,5 / 5 kg) a poznámku k nastaveniu (napr. „sedadlo na 4“).
- **Zápis sérií** – veľké tlačidlá + / − na váhu a opakovania, predvyplnené podľa minulého tréningu.
- **„Minule“** – hneď vidíš, čo si dal naposledy, takže si nemusíš nič pamätať.
- Rekord, odhad 1RM, graf progresu, celá história, časovač od poslednej série.
- Prehľad dnešného tréningu a všetkých predchádzajúcich.
- Záloha do súboru a obnova (napr. pri výmene telefónu).

## Android appka (APK) – odporúčané

`GYMBRO.apk` je normálna Android appka s celým GYMBRO vo vnútri, takže internet nepotrebuje vôbec.

1. Skopíruj `GYMBRO.apk` do mobilu (káblom, cez Google Drive, Discord…).
2. V mobile ho otvor (napr. v appke Súbory) a ťukni **Inštalovať**.
   Prvýkrát sa telefón opýta, či povoliť inštaláciu z tohto zdroja: **Nastavenia → Povoliť**.
3. GYMBRO je medzi aplikáciami a dá sa dať aj do priečinka.

APK sa zostavuje automaticky na GitHube (Actions → „Android APK“) pri každej zmene v `main`.
Novú verziu stačí nainštalovať cez starú, dáta ostanú.
Podpisový kľúč je v `C:\Users\richa\.gymbro-signing` a ako tajomstvo v repozitári – **nemaž ho**,
bez neho by sa nová verzia nedala nainštalovať cez starú.

## Webová verzia

Aplikácia sa musí **raz** otvoriť z internetovej adresy (https). Potom sa celá uloží do telefónu,
pridáš si ju na plochu a odvtedy funguje bez internetu – aj vo fitku bez signálu.

Najjednoduchšie a zadarmo cez **GitHub Pages**:

1. Na github.com si vytvor účet a nový verejný repozitár (napr. `gymbro`).
2. Klikni **Add file → Upload files** a nahraj obsah tohto priečinka
   (`index.html`, `style.css`, `app.js`, `sw.js`, `manifest.json` a priečinok `icons`).
3. **Settings → Pages → Branch: main → Save**. Po minúte dostaneš adresu
   `https://<tvoje-meno>.github.io/gymbro/`.
4. Otvor ju v mobile (Android: Chrome, iPhone: Safari) a daj **Pridať na plochu**.

Na stránke sú iba súbory aplikácie – tvoje váhy a fotky zostávajú v telefóne.

> Dáta patria k adrese, z ktorej appku otváraš. Vždy ju otváraj z tej istej adresy / ikony na ploche.

## Spustenie na počítači (na skúšanie)

```powershell
python -m http.server 8000
```

Potom otvor http://localhost:8000.

## Aktualizácia appky

Keď zmeníš súbory, v `sw.js` zvýš verziu (`gymbro-v2` → `gymbro-v3`) a nahraj ich znova.
Telefón si novú verziu stiahne pri ďalšom otvorení s internetom.
