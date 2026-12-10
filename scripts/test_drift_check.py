"""Tests de scripts/drift-check (stdlib) : python3 -I -m unittest discover -s scripts -p 'test_*.py'"""

import unittest
from importlib.machinery import SourceFileLoader
from pathlib import Path

dc = SourceFileLoader("drift_check", str(Path(__file__).with_name("drift-check"))).load_module()
n = dc.normalize_sql


class NormalizeSql(unittest.TestCase):
    def test_ignore_les_commentaires_ligne_et_bloc_imbrique(self):
        a = "select 1 -- un commentaire\n/* bloc /* imbriqué */ */ from t"

        self.assertEqual(n(a), n("select 1 from t"))

    def test_ignore_casse_et_blancs_hors_litteraux(self):
        self.assertEqual(n("SELECT  x\n\tFROM t ;"), n("select x from t"))

    def test_ignore_les_blancs_autour_des_parentheses_virgules_et_cast(self):
        self.assertEqual(n("f( a , b ) :: int"), n("f(a,b)::int"))

    def test_ignore_les_blancs_autour_d_un_operateur_isole(self):
        self.assertEqual(n("where g.id=p_gym_id and coalesce(x,'')=''"),
                         n("where g.id = p_gym_id and coalesce(x, '') = ''"))

    def test_garde_le_contenu_des_litteraux(self):
        self.assertNotEqual(n("select 'A  b'"), n("select 'a b'"))
        self.assertIn("'x -- pas un commentaire'", n("select 'x -- pas un commentaire'"))

    def test_garde_les_litteraux_dollar_et_echappements(self):
        self.assertNotEqual(n("select $q$A$q$"), n("select $q$a$q$"))
        self.assertEqual(n("select E'\\'' , 1"), "select e'\\'',1")

    def test_ne_confond_pas_deux_operateurs_distincts(self):
        # `#-` (suppression de chemin jsonb) n'est pas `#` suivi de `-`.
        self.assertNotEqual(n("select j #- '{a}'"), n("select j # -'{a}'"))
        self.assertNotEqual(n("select a - -1"), n("select a --1\n"))

    def test_garde_les_parametres_positionnels(self):
        self.assertNotEqual(n("select $1"), n("select $2"))


class StripTs(unittest.TestCase):
    def test_commentaires_seulement_sont_reconnus(self):
        self.assertEqual(dc.strip_ts("const a = 1 // note\n/* bloc */"), dc.strip_ts("const a = 1"))

    def test_un_changement_de_code_est_reconnu(self):
        self.assertNotEqual(dc.strip_ts("const a = '//x'"), dc.strip_ts("const a = '/x'"))


if __name__ == "__main__":
    unittest.main()
