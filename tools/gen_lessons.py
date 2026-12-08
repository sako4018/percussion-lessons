"""Генерира app/lessons.json — всеки урок има 4 примера по 8 такта.

    python tools/gen_lessons.py        всички уроци
    python tools/gen_lessons.py 12     само първите 12

Запис на такт: w h q qd 8 8d 16 t8 tq t16 s16 (t = в триола, s = в секстола); „r“ накрая = пауза (qr, 8r, t8r).
Уроците без неравноделен размер имат примери в 4/4, 4/4, 2/4, 3/4.
Тактовете се сглобяват от „клетки“ — парче за 1–2 удара (4/4) или за един дял (/8).
Случайността е с фиксиран seed, затова всяко пускане дава същия резултат.
"""
import json
import random
import sys
from fractions import Fraction as F
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "app" / "lessons.json"
EXAMPLES = 4
BARS = 8
METERS = ["4/4", "4/4", "2/4", "3/4"]
BEATS = {"w": F(4), "h": F(2), "qd": F(3, 2), "q": F(1), "8d": F(3, 4), "8": F(1, 2), "16": F(1, 4),
         "tq": F(2, 3), "t8": F(1, 3), "t16": F(1, 6), "s16": F(1, 6)}
LONG = {"q", "qd", "h", "w"}

SIXTEENTHS = "16 16 16 16"
G1 = "8 16 16"  # осмина + 2 шестнайсетини
G2 = "16 16 8"  # 2 шестнайсетини + осмина
D1, D2 = "8d 16", "16 8d"  # осмина с точка + шестнайсетина и обратно
R16 = ["16r 16 16 16", "16 16r 16 16", "16 16 16r 16", "16 16 16 16r"]
TRIPLET = "t8 t8 t8"
TRIPLETS_REST = ["t8 t8r t8", "t8r t8 t8", "t8 t8 t8r"]
TQ = "tq tq tq"  # двувременна триола
TQ_REST = ["tq tqr tq", "tqr tq tq", "tq tq tqr"]
SEXTUPLET = " ".join(["s16"] * 6)
GT1, GT1R = "8 t16 t16 t16", "8r t16 t16 t16"  # осмина + триола шестнайсетини
GT2, GT2R = "t16 t16 t16 8", "t16 t16 t16 8r"  # триола шестнайсетини + осмина
RESTS = ["qr", "8 8r", "8r 8", "16r 16 16 16"]
C3 = ["q 8", "8 8 8", "qd"]  # дял от 3 в 6/8, 9/8, 12/8
C3R = ["qr 8", "q 8r", "8 8r 8", "8r 8 8", "8 8 8r", "qdr"]

# клетки за дял от 2 и 3 осмини
P2, P2R = ["8 8", "q"], ["8 8r", "8r 8", "qr"]
P3, P3R = ["8 8 8", "q 8", "8 q"], ["8 8r 8", "8r 8 8", "8 8 8r", "qr 8", "8 qr"]


def base(tok):
    return tok[:-1] if tok.endswith("r") else tok


def is_rest(tok):
    return tok.endswith("r")


def length(cell):
    return sum(BEATS[base(t)] for t in cell.split())


def rest_only(cell):
    return all(is_rest(t) for t in cell.split())


def has_rest(cell):
    return any(is_rest(t) for t in cell.split())


def lesson(title, learn, tempo, *, first=None, focus=(), easy=(), extra=(),
           ts="4/4", parts=None, rest_from=None, no_q=False, max_rest=1, p3=None, p3r=None):
    """first — готов пример 1; focus — групи клетки, от всяка трябва да има поне една в такта;
    rest_from — от кой пример (0 = първия) в /8 размерите влизат паузи; p3/p3r — клетки за дял от 3."""
    return dict(title=title, learn=learn, tempo=tempo, first=first, focus=[list(g) for g in focus],
                easy=list(easy), extra=list(extra), ts=ts, parts=parts, rest_from=rest_from,
                no_q=no_q, max_rest=max_rest, p3=p3, p3r=p3r)


def odd(title, ts, parts, learn, tempo, **kw):
    return lesson(title, learn, tempo, ts=ts, parts=parts, **kw)


LESSONS = [
    # 1–12: пример 1 е вече одобреният
    lesson("Четвъртини ноти и четвъртини паузи",
           ["Четвъртина нота – един удар", "Четвъртина пауза – един удар тишина", "Броене 1, 2, 3, 4"], 60,
           first=["q q q q", "q qr q qr", "q q qr q", "qr q qr q", "q qr q q", "qr q q q", "q q q qr", "qr qr q q"],
           focus=[["qr"]], easy=["q"], max_rest=2),
    lesson("Четвъртини ноти и половини ноти",
           ["Половина нота – трае 2 удара", "Удряш веднъж, броиш две", "Смесване с четвъртини"], 60,
           first=["q q q q", "h h", "h q q", "q q h", "q h q", "q q q q", "h q q", "h h"],
           focus=[["h"]], easy=["q"]),
    lesson("Четвъртини ноти, половини ноти и паузи",
           ["Половина пауза – 2 удара тишина", "Паузите също се броят", "Всичко досега заедно"], 60,
           first=["h qr q", "q qr h", "hr q q", "q q hr", "q hr q", "hr h", "q q qr q", "h hr"],
           focus=[["qr", "hr"]], easy=["q", "h"]),
    lesson("Цели ноти, половини ноти и четвъртини ноти",
           ["Цяла нота – трае 4 удара", "Сравнение: цяла, половина, четвъртина", "Броене през целия такт"], 60,
           first=["q q q q", "w", "h q q", "w", "h h", "w", "q q h", "w"],
           focus=[["w", "h"]], easy=["q"]),
    lesson("Осмини ноти с четвъртини ноти",
           ["Осмина нота – половин удар", "Броене „1 и 2 и 3 и 4 и“", "Две осмини = една четвъртина"], 70,
           first=["q q q q", "8 8 8 8 8 8 8 8", "q 8 8 q 8 8", "8 8 q 8 8 q", "8 8 8 8 q q", "q q 8 8 8 8",
                  "8 8 q q 8 8", "q 8 8 8 8 q"],
           focus=[["8 8"]], easy=["q"]),
    lesson("Осмини ноти, четвъртини ноти и четвъртини паузи",
           ["Осмини след пауза", "Точно влизане след четвъртина пауза", "Смесване на осмини и четвъртини"], 70,
           first=["8 8 qr 8 8 qr", "q qr 8 8 8 8", "8 8 8 8 qr q", "qr 8 8 q qr", "qr q 8 8 qr", "8 8 qr qr 8 8",
                  "q 8 8 qr 8 8", "8 8 8 8 8 8 qr"],
           focus=[["qr"]], easy=["q", "8 8"]),
    lesson("Осмини паузи",
           ["Осмина пауза – половин удар тишина", "Удар на „и“", "Осмини и четвъртини с паузи"], 70,
           first=["8 8r 8 8r q qr", "8r 8 8r 8 q q", "q 8 8r qr 8r 8", "8 8 8r 8 qr q", "8r 8 q 8r 8 q",
                  "q 8r 8 8 8r qr", "8 8r 8 8r 8 8r 8 8r", "qr 8r 8 q 8 8"],
           focus=[["8 8r", "8r 8"]], easy=["q", "8 8"], extra=["qr"]),
    lesson("Шестнайсетини ноти",
           ["Шестнайсетина – четвърт удар", "Броене „1 е и а“", "Четири шестнайсетини = една четвъртина"], 60,
           first=["16 16 16 16 16 16 16 16 q q", "8 8 16 16 16 16 q 8 8", "q 16 16 16 16 8 8 q",
                  "16 16 16 16 16 16 16 16 16 16 16 16 q", "16 16 16 16 q 16 16 16 16 q",
                  "8 8 8 8 16 16 16 16 16 16 16 16", "q q 16 16 16 16 q", "16 16 16 16 8 8 16 16 16 16 q"],
           focus=[[SIXTEENTHS]], easy=["q", "8 8"]),
    lesson("Шестнайсетини ноти и осмини паузи",
           ["Шестнайсетини между паузи", "Точно спиране и влизане", "Всички дължини и паузи досега"], 60,
           first=["16 16 16 16 8 8r q qr", "8r 8 16 16 16 16 qr q", "q 8 8r 16 16 16 16 qr",
                  "16 16 16 16 qr 8 8r 8 8", "qr 16 16 16 16 8r 8 q", "16 16 16 16 8r 8 16 16 16 16 qr",
                  "8 8r qr 16 16 16 16 q", "16 16 16 16 16 16 16 16 8 8r qr"],
           focus=[[SIXTEENTHS], ["qr", "8 8r", "8r 8"]], easy=["q", "8 8"]),
    lesson("Ритмична група: осмина нота + 2 шестнайсетини ноти",
           ["Ритмичната група се свири в един удар", "Броене „1 и а“", "Ритмичната група между четвъртини и осмини"], 60,
           first=["8 16 16 q 8 16 16 q", "8 8 8 16 16 q q", "8 16 16 8 16 16 8 8 16 16 16 16",
                  "8 16 16 8 16 16 8 16 16 q", "q 8 16 16 q 8 16 16", "8 16 16 8 8 8 16 16 q",
                  "8 16 16 16 16 16 16 8 16 16 q", "8 16 16 8 16 16 q q"],
           focus=[[G1]], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Ритмична група: 2 шестнайсетини ноти + осмина нота",
           ["Ритмичната група се свири в един удар", "Броене „1 е и“", "Разлика с ритмичната група от урок 10"], 60,
           first=["16 16 8 q 16 16 8 q", "q 16 16 8 8 8 16 16 16 16", "16 16 8 16 16 8 16 16 8 8 8",
                  "16 16 8 16 16 8 16 16 8 q", "q 16 16 8 q 16 16 8", "16 16 8 8 8 16 16 8 q",
                  "16 16 16 16 16 16 8 16 16 8 q", "16 16 8 16 16 8 q q"],
           focus=[[G2]], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Комбинация на ритмичните групи",
           ["Смесване на двете ритмични групи", "Осмина пауза преди ритмична група", "Четене на по-сложен ритъм"], 60,
           first=["8 16 16 16 16 8 8 16 16 16 16 8", "8r 16 16 8 16 16 8r 8 q", "16 16 8 8r 8 8 16 16 8r 8",
                  "8 16 16 16 16 8 8r 16 16 q", "8 16 16 16 16 8 qr 8 16 16", "16 16 8 8r 16 16 8 16 16 q",
                  "8r 8 8 16 16 16 16 8 8r 8", "8 16 16 16 16 8 8 16 16 q"],
           focus=[[G1], [G2]], easy=["q", "8 8", SIXTEENTHS], extra=["8r 8", "8 8r", "8r 16 16"]),

    # 13–22
    lesson("Осмина пауза и 2 шестнайсетини ноти",
           ["Ритмична група „осмина пауза + 2 шестнайсетини“", "Ритмична група „2 шестнайсетини + осмина пауза“",
            "Смесване с четвъртини, осмини, шестнайсетини и паузите им"], 60,
           focus=[["8r 16 16", "16 16 8r"]], easy=["q", "8 8", SIXTEENTHS],
           extra=["qr", "8 8r", "8r 8", G1, G2, "16r 16 16 16"]),
    lesson("Осмина нота с точка и шестнайсетина нота",
           ["Осмина с точка + шестнайсетина – в един удар", "Обратното: шестнайсетина + осмина с точка",
            "Смесване с осмини, четвъртини и паузите им"], 60,
           focus=[[D1, D2]], easy=["q", "8 8"], extra=["qr", "8 8r", "8r 8"]),
    lesson("Ритмични групи и осмина нота с точка",
           ["Ритмични групи „осмина + 2 шестнайсетини“ и „2 шестнайсетини + осмина“",
            "Заедно с осмина с точка + шестнайсетина", "Бърза смяна между ритмичните групи"], 60,
           focus=[[G1, G2], [D1, D2]], easy=["q", "8 8", SIXTEENTHS], extra=["qr", "8r 8", "8 8r"]),
    lesson("Шестнайсетина пауза в ритмичната група",
           ["Шестнайсетина пауза на 1-во, 2-ро, 3-то и 4-то място", "Броене „1 е и а“ – пауза, без спиране",
            "Смесване с ритмичните групи, осмините и паузите"], 60,
           focus=[R16], easy=["q", "8 8", SIXTEENTHS], extra=["qr", "8 8r", "8r 8", G1, G2]),
    lesson("Синкоп",
           ["Синкоп: осмина – четвъртина – осмина", "Удар между ударите на метронома",
            "Синкопът заедно с ритмичните групи и паузите"], 60,
           focus=[["8 q 8"]], easy=["q", "8 8", G1, G2],
           extra=["qr", "8 8r", "8r 8", SIXTEENTHS, "8r 16 16", "16 16 8r", "16r 16 16 16"]),
    lesson("Четвъртина нота с точка",
           ["Точката удължава нотата с половината ѝ", "Четвъртина с точка + осмина = 2 удара",
            "Смесване с всички дължини и паузи"], 60,
           focus=[["qd 8"]], easy=["q", "8 8"],
           extra=["qr", "8 8r", "8r 8", SIXTEENTHS, G1, G2, "16r 16 16 16"]),
    lesson("Триола",
           ["Триола – 3 равни осмини в един удар", "Броене „1 три о ла“", "Триола и четвъртина"], 60,
           focus=[[TRIPLET]], easy=["q"]),
    lesson("Триоли и паузи",
           ["Триолата е главното – и с пауза вътре", "Триоли между четвъртини, осмини и шестнайсетини",
            "Паузите на всички дължини"], 60,
           focus=[[TRIPLET] + TRIPLETS_REST], easy=["q", "8 8"],
           extra=["qr", "8 8r", "8r 8", SIXTEENTHS, "16r 16 16 16"]),
    lesson("Триоли и шестнайсетини ноти",
           ["Смяна от триола към шестнайсетини", "3 или 4 удара в един удар",
            "Четвъртини, осмини и паузи между тях"], 60,
           focus=[[TRIPLET, "t8 t8r t8"], [SIXTEENTHS]], easy=["q", "8 8"],
           extra=["qr", "8 8r", "8r 8", "16r 16 16 16"]),
    lesson("Триоли, ритмични групи и шестнайсетинкови ритмични групи",
           ["Триола до ритмична група „осмина + 2 шестнайсетини“", "Триола до ритмична група „2 шестнайсетини + осмина“",
            "Бързо превключване между деленията"], 60,
           focus=[[TRIPLET], [G1, G2]], easy=["q", "8 8"], extra=["qr", SIXTEENTHS, "8r 8"]),

    # 23–36: неравноделни размери
    odd("5/8 — втори удължен дял", "5/8", [2, 3],
        ["Неравноделен размер 5/8 = 2 + 3", "Броене „1 2 | 1 2 3“", "Осмини и четвъртини"], 80),
    odd("5/8 с паузи", "5/8", [2, 3],
        ["5/8 = 2 + 3", "Четвъртина пауза и осмина пауза", "Осмини"], 80, rest_from=0, no_q=True),
    odd("5/8 — първи удължен дял", "5/8", [3, 2],
        ["5/8 = 3 + 2", "Броене „1 2 3 | 1 2“", "Осмини, четвъртини и паузи"], 80, rest_from=1),
    odd("7/8 — втори удължен дял", "7/8", [2, 3, 2],
        ["Неравноделен размер 7/8 = 2 + 3 + 2", "Броене „1 2 | 1 2 3 | 1 2“", "Осмини и четвъртини"], 80),
    odd("7/8 с паузи", "7/8", [2, 3, 2],
        ["7/8 = 2 + 3 + 2", "Четвъртина пауза и осмина пауза", "Осмини"], 80, rest_from=0, no_q=True),
    odd("7/8 — първи удължен дял", "7/8", [3, 2, 2],
        ["7/8 = 3 + 2 + 2", "Броене „1 2 3 | 1 2 | 1 2“", "Осмини, четвъртини и паузи"], 80, rest_from=1),
    odd("8/8 — първи и трети удължен дял", "8/8", [3, 2, 3],
        ["8/8 = 3 + 2 + 3", "Не е 4/4 — дяловете са неравни", "Осмини, четвъртини и паузи"], 80, rest_from=1),
    odd("8/8 — втори и трети удължен дял", "8/8", [2, 3, 3],
        ["8/8 = 2 + 3 + 3", "Броене „1 2 | 1 2 3 | 1 2 3“", "Осмини, четвъртини и паузи"], 80, rest_from=1),
    odd("8/8 — първи и втори удължен дял", "8/8", [3, 3, 2],
        ["8/8 = 3 + 3 + 2", "Броене „1 2 3 | 1 2 3 | 1 2“", "Осмини, четвъртини и паузи"], 80, rest_from=1),
    odd("9/8 — четвърти удължен дял", "9/8", [2, 2, 2, 3],
        ["9/8 = 2 + 2 + 2 + 3", "Примери 1–2: четвъртини и осмини", "Примери 3–4: и паузите им"], 90, rest_from=2),
    odd("9/8 — втори удължен дял", "9/8", [2, 3, 2, 2],
        ["9/8 = 2 + 3 + 2 + 2", "Примери 1–2: четвъртини и осмини", "Примери 3–4: и паузите им"], 90, rest_from=2),
    odd("9/8 — първи удължен дял", "9/8", [3, 2, 2, 2],
        ["9/8 = 3 + 2 + 2 + 2", "Примери 1–2: четвъртини и осмини", "Примери 3–4: и паузите им"], 90, rest_from=2),
    odd("10/8 — първи и четвърти удължен дял", "10/8", [3, 2, 2, 3],
        ["10/8 = 3 + 2 + 2 + 3", "Примери 1–2: четвъртини и осмини", "Примери 3–4: и паузите им"], 90, rest_from=2),
    odd("11/8 — трети удължен дял", "11/8", [2, 2, 3, 2, 2],
        ["11/8 = 2 + 2 + 3 + 2 + 2", "Примери 1–2: четвъртини и осмини", "Примери 3–4: и паузите им"], 90,
        rest_from=2),

    # 37–40: съставни размери
    odd("6/8 — осмини ноти и четвъртина нота с точка", "6/8", [3, 3],
        ["6/8 = 3 + 3, броене „1 2 3 | 1 2 3“", "Четвъртина с точка – цял дял от 3 осмини",
         "Четвъртина с точка пауза (от пример 2)"], 80, rest_from=1, p3=["8 8 8", "qd"], p3r=["qdr"]),
    odd("6/8 — ритмични групи и паузите им", "6/8", [3, 3],
        ["Ритмични групи: четвъртина + осмина, три осмини, четвъртина с точка", "Примери 1–2: само ритмичните групи",
         "Примери 3–4: и паузите им"], 80, rest_from=2, p3=C3, p3r=C3R),
    odd("9/8 — ритмични групи и паузите им", "9/8", [3, 3, 3],
        ["9/8 = 3 + 3 + 3", "Ритмични групи: четвъртина + осмина, три осмини, четвъртина с точка",
         "Примери 3–4: и паузите им"], 80, rest_from=2, p3=C3, p3r=C3R),
    odd("12/8 — ритмични групи и паузите им", "12/8", [3, 3, 3, 3],
        ["12/8 = 3 + 3 + 3 + 3", "Ритмични групи: четвъртина + осмина, три осмини, четвъртина с точка",
         "Примери 3–4: и паузите им"], 80, rest_from=2, p3=C3, p3r=C3R),

    # 41–50
    lesson("Двувременна триола",
           ["Двувременна триола – 3 четвъртини в 2 удара", "Триола в един удар до нея",
            "Четвъртини и четвъртина пауза"], 60,
           focus=[[TRIPLET], [TQ]], easy=["q", "qr"]),
    lesson("Двувременна триола и паузи",
           ["Триола и двувременна триола с пауза вътре", "Осмини между тях", "Паузите на осмина и четвъртина"], 60,
           focus=[[TRIPLET] + TRIPLETS_REST, [TQ] + TQ_REST], easy=["q", "8 8"], extra=["qr", "8 8r", "8r 8"]),
    lesson("Секстола",
           ["Секстола – 6 равни ноти в един удар", "Броене „1 та ка 2 та ка“", "Секстола, осмини и четвъртини"], 60,
           focus=[[SEXTUPLET]], easy=["q", "8 8"]),
    lesson("Секстола, осмини ноти и шестнайсетини ноти",
           ["Смяна между 4 и 6 ноти в удар", "Осмини паузи", "Секстола до шестнайсетини"], 60,
           focus=[[SEXTUPLET], ["8 8r", "8r 8"]], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Секстола и триоли",
           ["Смяна между 3 и 6 ноти в удар", "Четвъртини и осмини между тях", "Паузите им"], 60,
           focus=[[SEXTUPLET], [TRIPLET] + TRIPLETS_REST], easy=["q", "8 8"], extra=["qr", "8 8r", "8r 8"]),
    lesson("Ритмична група: осмина нота + триола",
           ["Осмина и триола от шестнайсетини – в един удар", "Ритмичната група до осмини и шестнайсетини",
            "Четвъртини между ритмичните групи"], 60,
           focus=[[GT1]], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Ритмична група: осмина нота + триола и паузи",
           ["Ритмичната група и с осмина пауза отпред", "Паузите на четвъртина, осмина и шестнайсетина",
            "Точно влизане след паузата"], 60,
           focus=[[GT1, GT1R], RESTS], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Ритмична група: триола + осмина нота",
           ["Триола от шестнайсетини и осмина – в един удар", "Ритмичната група до осмини и шестнайсетини",
            "Разлика с ритмичната група от урок 46"], 60,
           focus=[[GT2]], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Ритмична група: триола + осмина нота и паузи",
           ["Ритмичната група и с осмина пауза отзад", "Паузите на четвъртина, осмина и шестнайсетина",
            "Точно спиране след триолата"], 60,
           focus=[[GT2, GT2R], RESTS], easy=["q", "8 8", SIXTEENTHS]),
    lesson("Комбинация: осмина нота и триола",
           ["Двете ритмични групи заедно", "С паузите им", "Четене на по-сложен ритъм"], 60,
           focus=[[GT1, GT1R], [GT2, GT2R]], easy=["q", "8 8", SIXTEENTHS], extra=RESTS),
]


# ---------- Разсвирване ----------
# Тактовете тук не са случайни. Всеки пример е (тактове, ръце): тактовете се повтарят,
# докато станат 8, а ръцете (напр. "RRLL") се въртят подред през целия пример.

W4 = "q q q q"
W8 = " ".join(["8"] * 8)
W16 = " ".join(["16"] * 16)
WT = " ".join(["t8"] * 12)
WS = " ".join(["s16"] * 24)
# същите за 2/4 и 3/4
W4_2, W8_2, W16_2, WT_2 = "q q", "8 8 8 8", " ".join(["16"] * 8), " ".join(["t8"] * 6)
W4_3, W8_3, W16_3, WT_3 = "q q q", "8 8 8 8 8 8", " ".join(["16"] * 12), " ".join(["t8"] * 9)
WS_3 = " ".join(["s16"] * 18)


def warmup(title, learn, tempo, examples):
    s = lesson(title, learn, tempo)
    s["warmup"] = examples
    return s


def warmup_bars(pattern, hands, total):
    out, n = [], 0
    for i in range(BARS):
        tokens, beats = [], F(0)
        for t in pattern[i % len(pattern)].split():
            beats += BEATS[t]
            tokens.append(f"{t}:sd:{hands[n % len(hands)]}")
            n += 1
        assert beats == total, f"такт {i + 1} = {beats}, трябва {total}"
        out.append(" ".join(tokens))
    return out


WARMUPS = [
    warmup("Разсвирване: контрол на осмини",
           ["Единични удари – ръцете се редуват R L", "Четвъртини и осмини с еднаква сила на ударите",
            "Темпото не се променя при смяната"], 70,
           [([W4, W8], "RL"), ([W4, W8, W8, W8], "RL"), ([W4_2, W8_2], "RL"), ([W4_3, W8_3], "RL")]),
    warmup("Разсвирване: контрол на шестнайсетини",
           ["Осмини и шестнайсетини", "Ниски и равни удари, отпуснати ръце", "Броене „1 е и а“"], 60,
           [([W8, W16], "RL"), ([W8, W16, W16, W16], "RL"), ([W8_2, W16_2], "RL"), ([W8_3, W16_3], "RL")]),
    warmup("Разсвирване: контрол на триоли",
           ["Три равни удара във всяко време", "Всяка следваща триола започва с другата ръка",
            "Броене „1 три о ла“"], 60,
           [([W4, WT], "RL"), ([W8, WT], "RL"), ([W4_2, WT_2], "RL"), ([W4_3, WT_3], "RL")]),
    warmup("Единични удари: осмини, триоли и шестнайсетини",
           ["Single stroke roll – R L R L", "2, 3 и 4 удара в едно време", "Равен звук от двете ръце"], 60,
           [([W8, WT], "RL"), ([W8, WT, W16, WT], "RL"), ([W8_2, WT_2, W16_2, WT_2], "RL"),
            ([W8_3, WT_3, W16_3, WT_3], "RL")]),
    warmup("Двойни удари (RRLL): осмини и шестнайсетини",
           ["Double stroke roll – R R L L", "Вторият удар да звучи колкото първия",
            "Първо бавно, после по-бързо"], 60,
           [([W8], "RRLL"), ([W8, W16], "RRLL"), ([W16_2], "RRLL"), ([W16_3], "RRLL")]),
    warmup("Единичен парадидъл в осмини и шестнайсетини",
           ["R L R R  L R L L", "Два единични удара и един двоен", "Водещата ръка се сменя"], 60,
           [([W8], "RLRRLRLL"), ([W16], "RLRRLRLL"), ([W16_2], "RLRRLRLL"), ([W16_3], "RLRRLRLL")]),
    warmup("Двоен парадидъл в триоли и секстоли",
           ["R L R L R R  L R L R L L", "Четири единични удара и един двоен",
            "Първо в триоли, после в секстоли"], 60,
           [([WT], "RLRLRRLRLRLL"), ([WS], "RLRLRRLRLRLL"), ([WT_2], "RLRLRRLRLRLL"),
            ([WS_3], "RLRLRRLRLRLL")]),
    warmup("Парадидъл-дидъл в триоли и секстола",
           ["R L R R L L – водещата ръка не се сменя", "Пример 2 и 4: с лява водеща ръка L R L L R R",
            "Първо в триоли, после в секстоли"], 60,
           [([WT], "RLRRLL"), ([WS], "LRLLRR"), ([WT_2], "RLRRLL"), ([WS_3], "LRLLRR")]),
]
LESSONS += WARMUPS  # винаги накрая: напредъкът на учениците се пази по номера на урока


def pool_44(s, e):
    focus = [c for g in s["focus"] for c in g]
    cells = list(dict.fromkeys(focus + s["easy"] + (s["extra"] if e >= 1 else [])))
    return cells, [3 if c in focus else 1 for c in cells]


def gen_bar(rng, cells, weights, total):
    for _ in range(100):
        out, left = [], total
        while left > 0:
            opts = [(c, w) for c, w in zip(cells, weights) if length(c) <= left]
            if not opts:
                break
            c = rng.choices([o[0] for o in opts], [o[1] for o in opts])[0]
            out.append(c)
            left -= length(c)
        if left == 0:
            return out
    raise RuntimeError("не мога да напълня такт")


def pools_8(s, e):
    with_rests = s["rest_from"] is not None and e >= s["rest_from"]
    pools = {2: ["8 8"] if s["no_q"] else list(P2), 3: ["8 8 8"] if s["no_q"] else list(s["p3"] or P3)}
    weights = {k: [2] * len(v) for k, v in pools.items()}
    if with_rests:
        for k, extra in ((2, P2R), (3, s["p3r"] or P3R)):
            pools[k] += extra
            weights[k] += [1] * len(extra)
    return pools, weights, with_rests


def valid(s, cells, need_rest, focus, need_all):
    silent = sum(rest_only(c) for c in cells)
    if silent > s["max_rest"] or silent == len(cells):
        return False
    hits = [any(c in g for c in cells) for g in focus]
    if focus and not (all(hits) if need_all else any(hits)):
        return False
    return not need_rest or any(has_rest(c) for c in cells)


def strong_end(cells):
    return not has_rest(cells[-1]) and cells[-1].split()[-1] in LONG


def starts_rest(cells):
    return cells[0].split()[0].endswith("r")


def ends_rest(cells):
    return cells[-1].split()[-1].endswith("r")


def build(s, e, rng, total):
    focus, full = s["focus"], []
    if s["parts"]:
        pools, weights, need_rest = pools_8(s, e)
        make = lambda: [rng.choices(pools[p], weights[p])[0] for p in s["parts"]]
    else:
        cells, weights = pool_44(s, e)
        need_rest = False
        make = lambda: gen_bar(rng, cells, weights, total)
        # в 2/4 и 3/4: без клетки, които не се събират; група, която пълни целия такт, е задължителна
        # само през такт (иначе всеки такт е един и същ); ако групите не влизат заедно — поне една
        fit = [g for g in ([c for c in g if length(c) <= total] for g in focus) if g]
        full = [g for g in fit if total < 4 and min(map(length, g)) == total]
        focus = [g for g in fit if g not in full]
    need_all = sum(min(length(c) for c in g) for g in focus) <= total

    used = []
    prev_ends_rest = False  # не позволява пауза веднага след пауза през чертата на такта
    for i in range(BARS):
        chosen = None
        chosen_cand = None
        for attempt in range(3000):
            cand = make()
            full_bar = i % 2 == 0 and full
            if not valid(s, cand, need_rest, full if full_bar else focus, need_all):
                continue
            if prev_ends_rest and starts_rest(cand) and attempt < 2500:
                continue
            if i == BARS - 1:  # краят: дълга нота, а ако няма такава — поне без пауза
                if not (strong_end(cand) if attempt < 1500 else not has_rest(cand[-1])):
                    continue
            key = " ".join(cand)
            if used and key == used[-1] and attempt < 2900:  # в 2/4 понякога няма друг вариант
                continue
            if key in used and attempt < 2000:
                continue
            chosen = key
            chosen_cand = cand
            break
        if chosen is None:
            raise RuntimeError(f"„{s['title']}“: пример {e + 1}, такт {i + 1}")
        used.append(chosen)
        prev_ends_rest = ends_rest(chosen_cand)
    return used


def to_tokens(src, total):
    """„8 16 16 qr“ → токени с R/L; ръцете се редуват, от R във всеки такт."""
    out, hand, beats = [], "R", F(0)
    for t in src.split():
        beats += BEATS[base(t)]
        if is_rest(t):
            out.append(f"{base(t)}:r")
        else:
            out.append(f"{t}:sd:{hand}")
            hand = "L" if hand == "R" else "R"
    assert beats == total, f"„{src}“ = {beats}, трябва {total}"
    return " ".join(out)


def main():
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else len(LESSONS)
    lessons = []
    for n, s in enumerate(LESSONS[:limit], 1):
        meters = [s["ts"]] * EXAMPLES if s["parts"] else METERS
        if s["parts"]:
            assert sum(s["parts"]) == int(s["ts"].split("/")[0]), s["title"]
        examples = []
        for e, ts in enumerate(meters):
            num, den = map(int, ts.split("/"))
            total = F(num * 4, den)
            if "warmup" in s:
                pattern, hands = s["warmup"][e]
                examples.append(warmup_bars(pattern, hands, total))
                continue
            # seed от заглавието — пренареждането на уроците не променя примерите им
            bars = s["first"] if e == 0 and s["first"] else build(s, e, random.Random(f"{s['title']}/{e}"), total)
            assert len(bars) == BARS, s["title"]
            examples.append([to_tokens(b, total) for b in bars])
        item = {"id": f"l{n}", "title": s["title"], "learn": s["learn"], "tempo": s["tempo"], "timeSignature": meters[0]}
        if s["parts"]:
            item["parts"] = s["parts"]
        else:
            item["timeSignatures"] = meters
        item["examples"] = examples
        lessons.append(item)

    data = {"instruments": [{
        "id": "snare",
        "name": "Малък барабан",
        "subtitle": "Четене на ритъм",
        "voices": {"sd": {"name": "Малък барабан", "hint": "R = дясна, L = лява ръка", "key": "c/5", "sound": "snare"}},
        "lessons": lessons,
    }]}
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(lessons)} урока × {EXAMPLES} примера × {BARS} такта → {OUT.name}")


if __name__ == "__main__":
    main()
