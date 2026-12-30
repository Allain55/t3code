# T3 Fork: kiadások és frissítés

Ez a fork a T3 Code (pingdotgg/t3code) legutóbbi stabil kiadását és a fork saját commitjait
tartalmazza. A GitHub Actions minden nap magától ráteszi a fork commitjait az új upstream
kiadásra, és Windows- és Ubuntu-telepítőt készít belőle. A telepített app ezekből a kiadásokból
frissül, nem az upstreaméből. Kézi munka csak akkor kell, ha a fork egy commitja kódszinten ütközik
az upstream változásaival.

## Röviden

| Mikor                                                                | Mi történik / mit csinálsz                                                                                                                                                       |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Minden nap, 03:30 UTC (magyar idő szerint télen 04:30, nyáron 05:30) | Az Actions megnézi, van-e új, közzétett stabil upstream kiadás. Ha van, ráteszi a fork commitjait, ellenőriz, frissíti a `main`-t, és kiadja a telepítőket. Neked nincs teendőd. |
| A `main` változik (mergelt PR, `t3-fork publish`)                    | Ellenőrzi és kiadja a `main`-t úgy, ahogy van, akkor is, ha közben egy újabb upstream kiadás ütközés miatt vár.                                                                  |
| Az app jelzi, hogy van frissítés                                     | Frissítsd, mint eddig. Ubuntun jelszót kér.                                                                                                                                      |
| E-mailt kapsz, hogy a „Fork release” futás elbukott                  | Egy fork commit ütközik az új kiadással. A futás oldalán (Summary) ott a teendő; lásd _Kézi backport_. Addig minden gép a régi, működő verzión marad.                            |

## Telepítés (egyszer, gépenként)

A telepítők a fork [Releases](https://github.com/Allain55/t3code/releases) oldalán vannak, a
legfrissebb a „Latest” jelölésű.

- **Windows:** `T3-Code-<verzió>-x64.exe`. Aláíratlan, ezért a SmartScreen rákérdez: „További
  információ” → „Futtatás mindenképp”. Az eredeti T3 Code helyére települ, ugyanazokkal az adatokkal.
- **Ubuntu:** `sudo apt install ./T3-Code-<verzió>-amd64.deb`. Ha az eredeti T3 Code ugyanazzal a
  verziószámmal már fent van, kell a `--allow-downgrades` is: a Debian a `0.1.16-fork.1` verziót
  `0.1.16~fork.1`-ként kezeli, ami kisebb a `0.1.16`-nál. Ugyanazokat az adatokat használja (`~/.t3`).

Utána az app maga frissül a fork kiadásaiból.

**Ubuntun a kézi eszköz és a figyelő** (a `t3-fork` parancs, lásd _Kézi backport_ és _Figyelő_):

```
sudo apt install git gh
gh auth login
git clone https://github.com/Allain55/t3code.git ~/dev/projects/t3code-fork
install -D -m755 ~/dev/projects/t3code-fork/fork/bin/t3-fork ~/.local/bin/t3-fork
~/.local/bin/t3-fork watch install
```

Ha a `~/.local/bin` most jött létre, a `t3-fork` a következő bejelentkezéstől megy a teljes útvonal
nélkül. A kézi backporthoz ezen felül a Node és a Vite+ kell (`~/.local/share/vite-plus/bin/vp`).

## Visszaállás az eredeti T3 Code-ra

A fork és az eredeti ugyanazokat az adatokat használja, így bármikor vissza lehet állni. Az upstream
[kiadásai](https://github.com/pingdotgg/t3code/releases) közül töltsd le ugyanannak a verziónak a
telepítőjét, és telepítsd a fork helyére (Ubuntun: `sudo apt install ./T3-Code-0.1.16-amd64.deb`; ez a
Debian szerint frissítés, mert a `0.1.16` nagyobb a `0.1.16~fork.N`-nél). Utána az app újra az
upstream kiadásait követi. Régebbi verzióra ne állj vissza: az újabb verzió átalakíthatta az
adatbázist.

## Verziószám

`0.1.16-fork.2`: az eleje az upstream kiadás, amire a fork épül, a végén a fork buildjének sorszáma
ezen a kiadáson. A sorszám azért kell, hogy egy új fork PR után is legyen mire frissülnie az appnak.
A `main`-en egy „chore(fork): version X.Y.Z, as the release it is built on” commit állítja a
`package.json`-ok verzióját a kiadásé szerint (az upstream tagjeiben még az előző áll). Ezt a commitot
a backport minden kiadáshoz újra elkészíti, a régit nem viszi tovább.

## Kézi backport

Akkor kell, ha az Actions futás elbukott, mert egy fork commit ütközik az új kiadással. Nem sürgős:
addig minden gép a régi, működő verzión marad. A gépeden, terminálból:

1. `t3-fork backport start`: az első ütközésnél megáll, és megnyitja a fájlokat a VS Code-ban.
2. Oldd fel az ütközést. A fork része többnyire egyetlen bekötő sor: fogadd el az upstream változatát,
   és tedd vissza mellé ezt a sort.
3. `t3-fork backport continue`: ellenőriz, commitol, megy tovább. A 2–3. lépést ismételd, amíg ezt nem
   írja: „A backport kész”.
4. `t3-fork publish`: a kész backport lesz a `main`, és a GitHub kb. 40 perc alatt kiadja a telepítőket.

Ha elakadsz: `t3-fork backport status` megmutatja, hol tartasz, `t3-fork backport abort` leállítja, és a
`main` meg az appok érintetlenek maradnak.

### Részletek

```
t3-fork backport start             # a legújabb stabil kiadásra (vagy: start v0.1.17), 3-10 perc
```

Egyenként rakja rá a commitokat, és az első kódütközésnél megáll. Kiírja az ütköző fájlokat, és
fájlonként egy összefoglalót (`~/.t3-fork/next/context/*.md`): mit változtatott a fork commitja, és mit
az upstream. Terminálból indítva minden ütköző fájlt megnyit a VS Code háromutas merge editorában.

A fájlokban ilyen jelölők vannak:

```
<<<<<<< HEAD
  ...az upstream mostani változata...
||||||| parent of 1234567 (a fork commitja)
  ...a közös ős, amire a fork commit eredetileg épült...
=======
  ...a fork commit változata...
>>>>>>> 1234567 (a fork commitja)
```

Javítsd ki úgy, hogy **az upstream új viselkedése és a fork funkciója is megmaradjon**: a `|||||||` és
a `=======` közötti részből látszik, mit változtatott a fork; ugyanezt kell rávinni a `HEAD` részre.
Utána:

```
t3-fork backport continue          # ellenőriz, commitol, megy tovább; ütközésenként újra
t3-fork backport skip              # ezt a commitot kihagyja (a publish ilyenkor nem enged)
t3-fork backport abort             # leállítja; a main és az appok érintetlenek
t3-fork backport status            # hol tart
t3-fork publish                    # a kész backport lesz a main; az Actions kiadja
```

A `continue` sorban: ellenőrzi, hogy nem maradt ütközésjelölő; formáz, typecheckel; ellenőrzi a
commit PR-jának fork-szerződés sorait; lefuttatja a commit saját tesztjeit; újragenerálja a
fordításokat, ha a commit érinti őket (a katalógusokhoz kézzel soha nem kell nyúlni); commitol. A
végén a verzió-commit és a teljes ellenőrzés jön: typecheck, a fork tesztjei, fordítások, build,
fork-szerződés. Ha ez a végső ellenőrzés bukik el, javítsd a `~/dev/projects/t3code-fork-next`
mappában, és `t3-fork backport continue`.

A git `rerere` be van kapcsolva: egy egyszer már feloldott ütközést ezen a gépen legközelebb magától
ugyanúgy old fel. A GitHubon minden futás tisztán indul, ott ez nem segít.

**Fordítások:** a backport az új kulcsokat a fork commitjából veszi át. Ha egy fork commit csak
meglévő szövegek fordítását módosítja, azt a backport nem viszi át: azt kézzel kell.

**Tipikus helyzetek:**

- **Egy fork-bekötés ütközik**, például `...forkHandlers,` vagy egy `import … "../fork/…"` sor. Az
  upstream a szomszéd sorokat írta át: maradjon az ő változata, és mellé a fork sora.
- **Nincs ütközés, de a typecheck egy `src/fork/` fájlra jelez.** Az upstream átnevezett vagy áthelyezett
  valamit, amit a fork használ. A `src/fork/` fájlt igazítsd az új névhez a
  `~/dev/projects/t3code-fork-next` mappában, aztán `t3-fork backport continue`.
- **Az upstream átnevezett vagy kettévágott egy függvényt, amibe a fork belenyúlt.** A fork
  változtatását az új helyre kell vinni; az összefoglaló upstream commitlistájában látszik, hova került.
- **A typecheck szerint egy objektumból hiányzik egy mező**, például egy új upstream „exhaustive”
  lista miatt. A fork mezőjét abba is fel kell venni.
- **Egy fork tesztfájl `vi.mock`-ot használ, és a lint jelez.** Az upstream szabálya ezt tiltja; a
  fájl első sora legyen `// oxlint-disable t3code/no-mock-soup-in-tests -- <miért>`, ne az upstream listája.
- **Minden zöld, de egy funkció mégis eltűnt.** Erre való a fork-szerződés (lent).

## A main ága és az új PR-ok

- A `main` = a legutóbbi upstream kiadás + a fork commitjai. Ha új kiadásra lép, a régi
  `main-before-<tag>` néven megmarad.
- **Új fork PR-t a `main`-re építs**, és squash merge-dzsel mergeld. A merge után az Actions ellenőriz
  és kiad.
- **Ha egy PR-ág még egy korábbi kiadásra épülő `main`-ről indult,** rebase-eld az újra (a
  `main-before-<tag>` az a `main`, amiről az ág indult):
  `git fetch && git rebase --onto origin/main origin/main-before-<tag> <ág>`.
- **A `main`-t ne szinkronizáld kézzel az upstreammel** (GitHub „Sync fork”): a kiadásokat az Actions
  viszi.
- Az upstreamtől örökölt workflow-k le vannak tiltva; az Actions minden kiadás után letiltja az újakat.

## Hogyan írj a forkba, hogy ne ütközzön

Az ütközések nem a fork kódjának méretéből jönnek, hanem abból, hogy hány ponton ír bele upstream
fájlokba. Ezért:

- **A fork kódja saját fájlban van**, a csomag `src/fork/` mappájában (`apps/web/src/fork/`,
  `apps/server/src/fork/`, `packages/contracts/src/fork/`, `packages/client-runtime/src/fork/`). A két
  csomagból `@t3tools/contracts/fork/<fájl>` és `@t3tools/client-runtime/fork/<fájl>` néven importálható.
- **Upstream fájlba csak bekötés kerül:** egy külön importsor és egy-egy egysoros hívás. Burkold be az
  upstream függvény eredményét (`withSideChatStatus(gt, thread, topStatus)`), és ne írd át a belsejét.
- **Upstream importlistát, kommentet és tesztet ne szerkessz.** Az import külön sor, két olyan sor között,
  amelyek régóta egymás mellett állnak; új mező vagy tulajdonság is ilyen helyre kerüljön.
- **A fork tesztjei a `fork/` mappákban vannak.** Ha a fork az upstream egy képernyőjének viselkedését
  változtatja meg, az egy kapcsoló az `apps/web/src/fork/flags.ts`-ben: az upstream tesztjei
  kikapcsolva futnak (`test/forkFlagsOff.setup.ts`), a fork tesztje bekapcsolja.
- **Az összetartozó PR-ok egy commitban vannak a `main`-en** (`… (#1, #3, #7, #11, backport onto …)`),
  hogy ugyanazokat a sorokat ne kelljen többször feloldani.

Próba, mielőtt az upstream kiad: `t3-fork rehearse` megmutatja, hol ütközne most a `main` az upstream
legfrissebb kiadásával, nightlyval együtt. Csak olvas, pár másodperc.

## Fork-szerződés: `fork/contract.tsv`

Minden fork PR-hoz 1–3 sor arról, hol kötődik be az upstream kódjába: PR szám, fájl, pontos szöveg,
leírás. Kiszűri, ha egy rosszul feloldott ütközés csendben kiejt egy funkciót (a v0.1.16-ra
váltáskor így tűnt el a „Customize thread…” menüpont, és a typecheck meg a tesztek is átmentek).
**Új fork PR-nál vegyél fel ide sorokat**, például egy prop átadásáról, egy hívásról, egy listaelemről.
Az utolsó, elhagyható oszlop azt mondja meg, hány helyen fordul elő a szöveg. Ha az upstream több (vagy
kevesebb) helyen használja, az nem állítja meg a frissítést, hanem a kiadás jegyzetébe kerül: ott a
fork funkciója még hiányozhat.
Ha egy backportnál egy bekötés máshova kerül (például az upstream átnevezett egy fájlt), a sort is
ott javítsd, a backport mappájának `fork/contract.tsv`-jében: mindig az ellenőrzött mappa saját
szerződése számít. Kézi ellenőrzés: `t3-fork contract [mappa]`.

## Figyelő

A GitHub szólás nélkül is leállíthatja a napi frissítést: ennél a forknál az ütemezett futást addig
nem indította, amíg az Actions fülön valaki nem engedélyezte (a workflow közben „active” volt), és egy
nyilvános repóban 60 nap tevékenység nélkül kikapcsolja az ütemezést. A `t3-fork watch` ezért ezen
a gépen naponta háromszor (9, 14 és 20 órakor, kihagyott időpont után induláskor) megnézi a GitHubot,
és tartós értesítést küld, ha:

- a „Fork release” workflow ki van kapcsolva;
- több mint 54 órája nem futott ütemezetten, vagyis két napi futás is elmaradt (egyet a GitHub néha
  kihagy); a `watch install` után a beállítás ideje számít;
- egy upstream kiadás több mint 30 órája kint van, de a forknak még nincs rá kiadása;
- 3 napja nem éri el a GitHubot (például lejárt a `gh` bejelentkezés); ébredés után 5 percig
  vár a hálózatra, mielőtt egy futás sikertelennek számít.

Ugyanarról naponta egyszer szól; ha az értesítés nem jelent meg (például bejelentkezéskor), a
következő ellenőrzés újra próbálja. Beállítás: `t3-fork watch install`; kézzel: `t3-fork watch`.

## GitHub Actions

- A folyamat: `.github/workflows/fork-release.yml`, a lépései: `fork/ci.sh`.
- Kézi indítás: Actions → „Fork release” → „Run workflow”. A `backport_tag` mezővel egy adott
  kiadásra kényszeríthető a backport. A `dry_run`-nal csak ellenőriz és buildel: a `main`-hez és a
  kiadásokhoz nem nyúl, a backport eredményét a `fork/ci-dry-run` ágra teszi.
- Csak a GitHubon közzétett upstream kiadásokat veszi figyelembe; az upstream a tagot a kiadás
  előtt teszi ki, és az a kiadás el is bukhat.
- A `main`-t egy külön, csak pusholó job pusholja, egy csak erre a repóra érvényes, írási jogú
  deploy key-jel (secret: `FORK_DEPLOY_KEY`), mert a beépített token nem pusholhat
  workflow-változást. Abban a jobban nem települ és nem fut semmilyen függőség.
- Ingyenes: a fork nyilvános repó, a szabványos gépek ott korlátlanok.

## Hol mi van

| Hely                              | Mi                                                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `fork/lib.sh`                     | a backport-motor (a GitHub és a kézi eszköz közös része)                                        |
| `fork/ci.sh`                      | a GitHub Actions lépései                                                                        |
| `fork/t3-fork`                    | a kézi eszköz és a figyelő; a gépeden `t3-fork` néven fut, mindig a `main` szerinti változatban |
| `fork/bin/t3-fork`                | a `~/.local/bin/t3-fork`: letölti a `main`-t, és annak `fork/t3-fork`-ját futtatja              |
| `fork/contract.tsv`               | a fork-szerződés                                                                                |
| `fork/i18n/`                      | a fordítási katalógusok újragenerálása backportnál                                              |
| `fork/tests/engine.sh`            | a motor tesztjei (`bash fork/tests/engine.sh`, hálózat nélkül, `/tmp`-ben)                      |
| `~/dev/projects/t3code-fork-next` | a kézi backport mappája                                                                         |
| `~/.t3-fork/next/`                | a kézi backport állapota, naplója, ütközés-összefoglalói                                        |
| `~/.t3-fork/watch/`               | a figyelő állapota; időzítő: `~/.config/systemd/user/t3-fork-watch.timer`                       |
