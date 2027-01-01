# Pastor Alemão N1 — remodelagem Forge (pós-reprovação Fatia 1)

Veredito Lucas 2027-01-01 18:49 BRT: Fatia 1 procedural "muito longe do esperado ... muito Roblox". PR jogo #777 fechada sem merge; presença técnica (placement/flag/testes) preservada como registro, visual reprovado.

## Régua
Referência oficial: Docs/referencias/mascotes/pastor-alemao/nivel-01.jpg (Khaaos_Run main), SHA-256 do original 285cc9f601736a3a65cd249c8b6120974c6f5a1aa4c978a86f44a0a60950bc40. Pastor adulto, pelagem longa preto/canela, manto preto dorsal, orelhas eretas, focinho preto, peito/rufo claro, cauda peluda baixa, patas apoiadas, sem armadura/presas expostas no N1. Referência é régua, não textura/asset copiado.

## Estado medido de partida
GLB Forge atual SM_Mascote_PastorAlemao_Guilda.glb: 527.304 bytes, SHA-256 6b7e24710b2df2b92fc4e4853fa471fcd660f5662a5cb9fb81be80c1078c0038, 3.970 tris, 4 meshes, 1 material, 1 imagem, 0 skins, 0 animações. Não aprovado.

## Gates (um artefato por vez, EVA em treinamento)
0. Canal+leitura: receipt versionado + hash referência + perguntas-golden; stall ack 30min/checkpoint 2h.
1. Silhueta/proporção: mesh estática GLB 1u=1m Y-up, altura cernelha ~0,65m, previews frente/lateral/3-4 tamanho telefone ao lado da régua; Lucas julga antes UV.
2. UV/PBR: checker sem distorção grosseira; basecolor/normal/roughness próprios, pelagem por material+cards controlados sem overdraw descontrolado; preview mapa a mapa.
3. Rig: skeleton quadrúpede nomeado, skin weights, bind/rest documentados; peças futuras socketadas por osso, sem skin na peça rígida.
4. Clipe: trote com foot lock, root speed = passada, 2 passadas sem patinar em vídeo/preview; depois idle/derru­bada um por vez.
5. Orçamento G100: tris/LOD/draws/textura medidos, FPS Low/High; blueprint 15k-22k é alvo a provar, não promessa.
6. Só após prova telefone aprovada: PR jogo presença atrás de flag, CI verde head exato, merge Lucas, BUILD novo, veredito G100.

Sem título PhD, sem realismo oficial, sem mascote no ar antes desses gates.
