# T3 Fork: kiadások és frissítés

Ez a fork a T3 Code (pingdotgg/t3code) legutóbbi stabil kiadását és a fork saját commitjait
tartalmazza. A GitHub Actions minden nap magától ráteszi a fork commitjait az új upstream
kiadásra, és Windows- és Ubuntu-telepítőt készít belőle. A telepített app ezekből a kiadásokból
frissül, nem az upstreaméből. Kézi munka csak akkor kell, ha a fork egy commitja kódszinten ütközik
az upstream változásaival.

## Röviden

| Mikor | Mi történik / mit csinálsz |
|---|---|
| Minden nap, 03:30 UTC (magyar idő szerint télen 04:30, nyáron 05:30) | Az Actions megnézi, van-e új, közzétett stabil upstream kiadás. Ha van, ráteszi a fork commitjait, ellenőriz, frissíti a `main`-t, és kiadja a telepítőket. Neked nincs teendőd. |
| A `main` változik (mergelt PR, `t3-fork publish`) | Ellenőrzi és kiadja a `main`-t úgy, ahogy van, akkor is, ha közben egy újabb upstream kiadás ütközés miatt vár. |
| Az app jelzi, hogy van frissítés | Frissítsd, mint eddig. Ubuntun jelszót kér. |
| E-mailt kapsz, hogy a „Fork release” futás elbukott | Egy fork commit ütközik az új kiadással. A futás oldalán (Summary) ott a teendő; lásd *Kézi backport*. Addig minden gép a régi, működő verzión marad. |

## Telepítés (egyszer, gépenként)

A telepítők a fork [Releases](https://github.com/Allain55/t3code/releases) oldalán vannak, a
legfrissebb a „Latest” jelölésű.

- **Windows:** `T3-Code-<verzió>-x64.exe`. Aláíratlan, ezért a SmartScreen rákérdez: „További
  információ” → „Futtatás mindenképp”. Az eredeti T3 Code helyére települ, ugyanazokkal az adatokkal.
- **Ubuntu:** `sudo apt install ./T3-Code-<verzió>-amd64.deb`. Ha az eredeti T3 Code ugyanazzal a
  verziószámmal már fent van, kell a `--allow-downgrades` is: a Debian a `0.1.16-fork.1` verziót
  `0.1.16~fork.1`-ként kezeli, ami kisebb a `0.1.16`-nál. Ugyanazokat az adatokat használja (`~/.t3`).

Utána az app maga frissül a fork kiadásaiból.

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

Akkor kell, ha az Actions futás elbukott, mert egy fork commit ütközik az új kiadással. A te
gépeden, terminálból (innen nyitja meg a VS Code-ot):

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

- **Az upstream átnevezett vagy kettévágott egy függvényt, amibe a fork belenyúlt.** A fork
  változtatását az új helyre kell vinni; az összefoglaló upstream commitlistájában látszik, hova került.
- **A typecheck szerint egy objektumból hiányzik egy mező**, például egy új upstream „exhaustive”
  lista miatt. A fork mezőjét abba is fel kell venni.
- **Egy fork tesztfájl `vi.mock`-ot használ, és a lint jelez.** Az upstream szabálya ezt tiltja; a
  fájlt az `oxlint-plugin-t3code/legacy-mock-soup-allowlist.json` listára lehet venni.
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

## Fork-szerződés: `fork/contract.tsv`

Minden fork PR-hoz 1–3 sor arról, hol kötődik be az upstream kódjába: PR szám, fájl, pontos szöveg,
leírás. Kiszűri, ha egy rosszul feloldott ütközés csendben kiejt egy funkciót (a v0.1.16-ra
váltáskor így tűnt el a „Customize thread…” menüpont, és a typecheck meg a tesztek is átmentek).
**Új fork PR-nál vegyél fel ide sorokat**, például egy prop átadásáról, egy hívásról, egy listaelemről.
Kézi ellenőrzés: `t3-fork contract [mappa]`.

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

| Hely | Mi |
|---|---|
| `fork/lib.sh` | a backport-motor (a GitHub és a kézi eszköz közös része) |
| `fork/ci.sh` | a GitHub Actions lépései |
| `fork/t3-fork` | a kézi eszköz; a gépeden `t3-fork` néven fut, mindig a `main` szerinti változatban |
| `fork/contract.tsv` | a fork-szerződés |
| `fork/i18n/` | a fordítási katalógusok újragenerálása backportnál |
| `fork/tests/engine.sh` | a motor tesztjei (`bash fork/tests/engine.sh`, hálózat nélkül, `/tmp`-ben) |
| `~/dev/projects/t3code-fork-next` | a kézi backport mappája |
| `~/.t3-fork/next/` | a kézi backport állapota, naplója, ütközés-összefoglalói |
