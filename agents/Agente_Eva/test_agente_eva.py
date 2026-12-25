#!/usr/bin/env python3
"""Suíte da Agente Eva — standalone (python3 test_agente_eva.py), sem
pytest obrigatório. Cada teste prova uma afirmação dos documentos; o
número real de testes é o que o unittest reportar ao rodar."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agente_eva as eva


class TestBancos(unittest.TestCase):
    def test_tamanhos_e_unicidade(self):
        for nome in eva.ORDEM_PARTES:
            banco = eva.BANCOS[nome]
            self.assertEqual(len(banco), eva.RADICES[nome], nome)
            self.assertEqual(len(set(banco)), len(banco), nome)

    def test_fonotatica_por_construcao(self):
        for nome in eva.ORDEM_PARTES:
            padrao = eva.PADROES[nome]
            for gene in eva.BANCOS[nome]:
                self.assertEqual(len(gene), len(padrao), gene)
                for ch, tipo in zip(gene, padrao):
                    self.assertIn(ch, eva.CONSOANTES if tipo == "C"
                                  else eva.VOGAIS, gene)

    def test_familias_30_30_40(self):
        for nome in ("prefixo", "radical", "sufixo", "tema"):
            fams = eva.FAMILIAS[nome]
            for fam, alvo in (("dev", 0.30), ("cri", 0.30), ("uni", 0.40)):
                self.assertAlmostEqual(fams.count(fam) / len(fams), alvo,
                                       delta=0.02, msg=f"{nome}/{fam}")
        self.assertTrue(all(f == "uni" for f in eva.FAMILIAS["ligacao"]))

    def test_bancos_limpos_de_blocklist_e_fragmentos(self):
        for nome in eva.ORDEM_PARTES:
            for gene in eva.BANCOS[nome]:
                self.assertFalse(any(w in gene for w in eva.BLOCKLIST), gene)
                if nome != "sufixo":
                    self.assertFalse(
                        any(f in gene for f in eva._FRAGMENTOS), gene)
        for gene in eva.BANCOS["sufixo"]:
            self.assertNotIn(gene, eva._SUFIXOS_VETADOS)


class TestMaternidade(unittest.TestCase):
    def test_feistel_roundtrip(self):
        indices = list(range(2000)) + [2**40 - 1, 2**39, 123_456_789_012]
        for s in indices:
            self.assertEqual(eva.feistel_inversa(eva.feistel(s)), s)

    def test_determinismo(self):
        self.assertEqual(eva.nascimento(3, 777), eva.nascimento(3, 777))

    def test_injetividade_amostral_200k(self):
        tokens = {eva.nascimento(0, s)["token"] for s in range(200_000)}
        self.assertEqual(len(tokens), 200_000)

    def test_oito_formas_distinguiveis(self):
        vistas = {}
        for s in range(20_000):
            cert = eva.nascimento(0, s)
            forma_det, era_det = eva.classificar_forma(cert["token"])
            self.assertEqual((forma_det, era_det), (cert["forma"], 0))
            vistas.setdefault(cert["forma"], cert["token"])
            if len(vistas) == 8:
                break
        self.assertEqual(len(vistas), 8, vistas)

    def test_formas_injetivas_entre_si(self):
        partes = ["juka", "funo", "se", "fuzuz", "imo"]
        tokens = [eva._formatar(partes, forma, 0) for forma in range(8)]
        self.assertEqual(len(set(tokens)), 8)
        for forma, token in enumerate(tokens):
            self.assertEqual(eva.classificar_forma(token), (forma, 0), token)
        # com era, continuam distinguíveis e sem colidir com era 0
        tokens_era = [eva._formatar(partes, forma, 1) for forma in range(8)]
        self.assertEqual(len(set(tokens + tokens_era)), 16)
        for forma, token in enumerate(tokens_era):
            self.assertEqual(eva.classificar_forma(token), (forma, 1), token)

    def test_hibrido_recomputavel(self):
        for s in range(0, 5000, 7):
            cert = eva.nascimento(1, s)
            fams = {cert["familias"][n] for n in
                    ("prefixo", "tema", "radical", "sufixo")}
            self.assertEqual(cert["hibrido"], len(fams) >= 2)

    def test_era_marcador_e_limite(self):
        cert = eva.nascimento(1095, 0)
        self.assertEqual(cert["era"], 1)
        self.assertTrue(cert["token"].endswith("_e01"))
        self.assertEqual(eva.classificar_forma(cert["token"]),
                         (cert["forma"], 1))
        cert255 = eva.nascimento(280_000, 0)
        self.assertEqual(cert255["era"], 255)
        self.assertTrue(cert255["token"].endswith("_eff"))
        with self.assertRaises(ValueError):
            eva.nascimento_por_indice(eva.INDICE_MAXIMO)

    def test_sete_selos_amostra(self):
        for s in range(8000):
            cert = eva.nascimento(2, s)
            self.assertEqual(set(cert["selos"]),
                             {"ascii", "comprimento", "fonotatica",
                              "identificador", "inofensivo", "inedito",
                              "reproduzivel"})
            self.assertTrue(all(cert["selos"].values()), cert)
            self.assertTrue(cert["universal"])

    def test_certidao_completa_e_fingerprint(self):
        cert = eva.nascimento(0, 42)
        for campo in ("token", "dia", "slot", "indice", "era", "forma",
                      "forma_nome", "genoma", "digitos", "familias",
                      "hibrido", "universal", "selos", "fingerprint"):
            self.assertIn(campo, cert)
        partes = [cert["genoma"][n] for n in eva.ORDEM_PARTES]
        canonico = "|".join(["eva1", str(cert["indice"]), cert["token"]]
                            + partes + [str(cert["forma"])])
        self.assertEqual(cert["fingerprint"],
                         hashlib.sha256(canonico.encode()).hexdigest())

    def test_dominios_diarios_disjuntos(self):
        dia0 = {eva.nascimento(0, s)["token"] for s in range(5000)}
        dia1 = {eva.nascimento(1, s)["token"] for s in range(5000)}
        self.assertFalse(dia0 & dia1)
        self.assertEqual(eva.nascimento(1, 0)["indice"],
                         eva.ALCANCE_DIARIO)

    def test_capacidade_matematica(self):
        cap = eva.capacidade()
        self.assertEqual(cap["nascimentos_por_era"], 2**40)
        self.assertEqual(cap["eras_marcador_eXX"], 256)
        self.assertEqual(cap["nascimentos_totais"], 2**48)
        self.assertEqual(cap["alcance_diario"], 1_005_000_000)

    def test_sugestao_para_hash(self):
        h = hashlib.sha256(b"SM_Barril_CIGKV.glb").hexdigest()
        s1, s2 = eva.sugestao_para_hash(h), eva.sugestao_para_hash(h)
        self.assertEqual(s1, s2)
        self.assertIn("nomear", s1["nota"])
        with self.assertRaises(ValueError):
            eva.sugestao_para_hash("xyz")


class TestBercario(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = os.path.join(self.tmp.name, "bercario.db")
        self.bercario = eva.Bercario(self.db)

    def tearDown(self):
        self.bercario.close()
        self.tmp.cleanup()

    def test_cunhar_status_cumulativo(self):
        r0 = self.bercario.cunhar(0, 1000)
        r1 = self.bercario.cunhar(1, 1000)
        self.assertEqual((r0["cunhados"], r1["cumulativo"]), (1000, 2000))
        status = self.bercario.status()
        self.assertEqual(status["nascimentos"], 2000)
        self.assertEqual(len(status["epocas"]), 2)
        self.assertEqual(status["quota_diaria"], 1000)

    def test_cunhar_idempotente(self):
        self.bercario.cunhar(0, 500)
        r = self.bercario.cunhar(0, 500)
        self.assertEqual((r["novos"], r["cunhados"]), (0, 500))

    def test_quota_imutavel(self):
        self.bercario.cunhar(0, 500)
        with self.assertRaises(ValueError):
            self.bercario.cunhar(1, 501)

    def test_cunhagem_grande_exige_confirmacao(self):
        with self.assertRaises(ValueError):
            self.bercario.cunhar(0, eva.LIMITE_SEM_CONFIRMACAO + 1)

    def test_verificar_e_adulteracao_detectada(self):
        self.bercario.cunhar(0, 200)
        v = self.bercario.verificar(0, amostras=200)
        self.assertTrue(v["integro"])
        self.bercario.conn.execute(
            "UPDATE nascimentos SET token='adulterado' WHERE slot=7")
        self.bercario.conn.commit()
        v = self.bercario.verificar(0, amostras=200)
        self.assertFalse(v["integro"])
        self.assertEqual(len(v["falhas"]), 1)

    def test_reencarnar_identico(self):
        self.bercario.cunhar(0, 1000)
        self.bercario.cunhar(1, 1000)
        r = self.bercario.reencarnar(0, 1)
        self.assertTrue(r["identico"], r)

    def test_nomear_idempotente_sem_reuso(self):
        h1 = hashlib.sha256(b"asset-a").hexdigest()
        h2 = hashlib.sha256(b"asset-b").hexdigest()
        a1 = self.bercario.nomear("asset", "barril", h1)
        a1b = self.bercario.nomear("asset", "barril", h1)
        a2 = self.bercario.nomear("asset", "tanque", h2)
        self.assertEqual(a1["token"], a1b["token"])
        self.assertTrue(a1b["alocacao"]["ja_existia"])
        self.assertNotEqual(a1["token"], a2["token"])
        self.assertNotEqual(a1["indice"], a2["indice"])

    def test_nomear_e_cunhar_nao_colidem(self):
        h = hashlib.sha256(b"x").hexdigest()
        aloc = self.bercario.nomear("job", "primeiro", h)  # índice 0
        r = self.bercario.cunhar(0, 100)
        self.assertEqual(r["pulados_alocacao"], 1)
        tokens = {row[0] for row in self.bercario.conn.execute(
            "SELECT token FROM nascimentos")}
        self.assertNotIn(aloc["token"], tokens)
        self.assertEqual(len(tokens), 100)

    def test_correcao_de_parto(self):
        original = eva.nascimento

        def nascimento_falho(dia, slot):
            cert = original(dia, slot)
            if dia == 0 and slot == 0:
                cert = {**cert, "universal": False,
                        "selos": {**cert["selos"], "inofensivo": False}}
            return cert

        eva.nascimento = nascimento_falho
        try:
            r = self.bercario.cunhar(0, 100)
        finally:
            eva.nascimento = original
        self.assertEqual(r["correcoes"], 1)
        self.assertEqual(r["cunhados"], 100)
        slots = {row[0] for row in self.bercario.conn.execute(
            "SELECT slot FROM nascimentos WHERE dia=0")}
        self.assertNotIn(0, slots)
        self.assertIn(100, slots)  # margem absorveu a correção


class TestOrgaos(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.runtime = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def test_hipocampo_bm25_rrf(self):
        hip = eva.Hipocampo(os.path.join(self.runtime, "hip.jsonl"))
        hip.lembrar("o barril do CIGKV foi aprovado no G100")
        hip.lembrar("receita de bolo de cenoura com chocolate")
        hip.lembrar("barril barril barril tanque hummer")
        resultados = hip.buscar("barril CIGKV")
        self.assertTrue(resultados)
        self.assertIn("CIGKV", resultados[0]["texto"])
        self.assertTrue(all("bm25" in r and "rrf" in r
                            for r in resultados))
        self.assertEqual(hip.buscar("xilofone inexistente"), [])

    def test_fagocito_chunking(self):
        hip = eva.Hipocampo(os.path.join(self.runtime, "hip.jsonl"))
        texto = " ".join(f"palavra{i}" for i in range(200))
        r = eva.engolir(hip, texto, fonte="teste")
        self.assertGreater(r["chunks"], 1)
        self.assertEqual(hip.estatisticas()["memorias"], r["chunks"])

    def test_cerebelo_valida_coage_e_recusa(self):
        ok = eva.validar_forma({"dia": "3", "ativo": "true"},
                               {"dia": "int", "ativo": "bool"},
                               obrigatorios=("dia",))
        self.assertTrue(ok["ok"])
        self.assertEqual(ok["valor"], {"dia": 3, "ativo": True})
        self.assertFalse(eva.validar_forma(
            {"dia": "abc"}, {"dia": "int"})["ok"])
        self.assertFalse(eva.validar_forma(
            {"extra": 1}, {"dia": "int"})["ok"])
        self.assertFalse(eva.validar_forma(
            {}, {"dia": "int"}, obrigatorios=("dia",))["ok"])
        self.assertFalse(eva.validar_forma(
            {"dia": True}, {"dia": "int"})["ok"])

    def test_rrna_mutacao_registrada(self):
        tentativas = []

        def fn(estrategia):
            tentativas.append(estrategia)
            if estrategia > 1000:
                raise RuntimeError("lote grande demais")
            return "ok"

        r = eva.executar_com_mutacao(fn, [50_000, 10_000, 1_000])
        self.assertEqual(r["resultado"], "ok")
        self.assertEqual(len(r["mutacoes"]), 2)
        with self.assertRaises(RuntimeError):
            eva.executar_com_mutacao(
                lambda e: (_ for _ in ()).throw(ValueError("sempre")),
                [1, 2])

    def test_imune_recusa_sem_prova(self):
        bercario = eva.Bercario(os.path.join(self.runtime, "b.db"))
        try:
            r = eva.auditar(bercario, 0)
            self.assertTrue(r["recusa_declarar_integridade"])
            bercario.cunhar(0, 100)
            r = eva.auditar(bercario, 0, amostras=100)
            self.assertFalse(r["recusa_declarar_integridade"])
        finally:
            bercario.close()

    def test_cortex_planeja(self):
        plano = eva.planejar("cunhar dia 0 e auditar integridade")
        especialistas = [t["especialista"] for t in plano]
        self.assertIn("maternidade", especialistas)
        self.assertIn("imune", especialistas)
        self.assertEqual(especialistas[-1], "cerebelo")

    def test_ferramentas_despacho(self):
        manifesto = eva.ferramentas()
        nomes = {f["nome"] for f in manifesto["ferramentas"]}
        self.assertIn("eva_nomear", nomes)
        cert = eva.chamar("eva_certidao", dia=0, slot=42)
        self.assertEqual(cert["token"], eva.nascimento(0, 42)["token"])
        with self.assertRaises(ValueError):
            eva.chamar("eva_inexistente")
        with self.assertRaises(ValueError):
            eva.chamar("eva_certidao", dia="zero", slot=1)
        with self.assertRaises(ValueError):
            eva.chamar("eva_certidao", dia=0)  # falta slot

    def test_pulso_completo(self):
        agente = eva.Eva(runtime_dir=self.runtime)
        try:
            rel = agente.pulso(dia=0, quota=1000)
        finally:
            agente.close()
        self.assertEqual(rel["cunhagem"]["cunhados"], 1000)
        self.assertTrue(rel["auditoria"]["integro"])
        self.assertTrue((Path(self.runtime) / "relatorios"
                         / "pulso_dia0.json").exists())
        self.assertTrue((Path(self.runtime) / "relatorios"
                         / "pulso_dia0.md").exists())

    def test_fundir_nove_orgaos(self):
        fusao = eva.fundir()
        self.assertEqual(fusao["total_orgaos"], 9)
        self.assertEqual(len(fusao["fingerprint_fusao"]), 64)


class TestCLI(unittest.TestCase):
    def _rodar(self, *args, entrada=None):
        return subprocess.run(
            [sys.executable,
             str(Path(__file__).resolve().parent / "agente_eva.py"), *args],
            capture_output=True, text=True, input=entrada, timeout=120)

    def test_cli_smoke(self):
        with tempfile.TemporaryDirectory() as tmp:
            r = self._rodar("capacidade")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(json.loads(r.stdout)["eras_marcador_eXX"], 256)

            r = self._rodar("certidao", "--dia", "0", "--slot", "42")
            self.assertEqual(json.loads(r.stdout)["token"],
                             eva.nascimento(0, 42)["token"])

            r = self._rodar("cunhar", "--dia", "0", "--quota", "1000",
                            "--runtime", tmp)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(json.loads(r.stdout)["cunhados"], 1000)

            r = self._rodar("verificar", "--dia", "0", "--runtime", tmp)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertTrue(json.loads(r.stdout)["integro"])

            h = hashlib.sha256(b"cli").hexdigest()
            r = self._rodar("nomear", "--tipo", "asset", "--rotulo", "x",
                            "--hash", h, "--runtime", tmp)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("token", json.loads(r.stdout))

            r = self._rodar("conversar", "--runtime", tmp,
                            entrada="ajuda\ncertidao dia 0 slot 42\nsair\n")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn(eva.nascimento(0, 42)["token"], r.stdout)

            r = self._rodar("cunhar", "--dia", "0", "--quota",
                            str(eva.LIMITE_SEM_CONFIRMACAO + 1),
                            "--runtime", tmp)
            self.assertEqual(r.returncode, 2)
            self.assertIn("confirmar-grande", r.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
