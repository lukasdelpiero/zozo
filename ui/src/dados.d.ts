/* =============================================================
   ZoZo — tipos dos dados (documento cifrado e respostas do serviço)
   ------------------------------------------------------------
   Fonte única do formato dos dados: o serviço (js/data/servico.ts)
   é conferido contra estes tipos (LEITURAS e ESCRITAS devolvem
   exatamente RespostasServico[ação]) e as telas recebem os mesmos
   tipos por ctx.loadData / ctx.bridge.request. Mudou o que o
   serviço devolve? Mude aqui: o compilador aponta cada tela afetada.
   ============================================================= */
export {};

declare global {
  /* ---------------- documento (o que fica cifrado no servidor) ---------------- */
  type Id = string;
  type Moeda = CodigoMoeda;
  type Sentido = "entrada" | "saida";
  type TipoConta = "cartao" | "corrente" | "poupanca" | "investimento" | "emprestimo" | "outros";
  /** "fatura": pagamento de fatura (só o "Pagar fatura" cria; não está nos menus de tipo) */
  type TipoLancamento = "regular" | "recorrente" | "interno" | "receita" | "estorno" | "debito" | "fatura";

  interface PontoSaldo { data: string; saldo: number }
  interface CicloCartao { fechamento: number | null; vencimento: number | null }
  interface ContratoEmprestimo { valorContratado: number | null; primeiroVencimento: string | null; parcelas: number | null; valorParcela: number | null }
  interface Conta {
    id: Id; nome: string; tipo: string; historico: PontoSaldo[]; ultimos4Digitos?: string; cor?: string | null; tipoInvestimento?: string;
    instituicao?: string; limite?: number | null; fechamento?: number | null; vencimento?: number | null; ciclos?: Record<string, CicloCartao>;
    emprestimo?: ContratoEmprestimo | null; oculta?: boolean; moeda?: Moeda;
  }
  interface Categoria {
    id: Id; nome: string; icone: string; cor: string | null; grupo: string | null; reservado: number; status: string;
    orcamentos?: Record<string, number>; moeda?: Moeda;
  }
  interface Perfil { id: Id; nome: string; cor: string | null; orcamento: number; arquivado?: boolean; moeda?: Moeda }
  interface Divisao { id: Id; total: number; partes: number }
  /** Efeito já aplicado no saldo de uma conta (conciliado em sincronizarSaldos: nunca em dobro) */
  interface Efeito { contaId: Id; delta: number }
  interface Lancamento {
    id: Id; data: string; descricao: string; valor: number; tipo: string;
    contaId?: Id | null; categoriaId?: Id | null; perfilId?: Id | null; notas?: string;
    recorrencia?: string | null; parcelaAtual?: number | null; parcelaTotal?: number | null;
    sentido?: Sentido | null; direcao?: Sentido | null; serieId?: string | null; competencia?: string; encerradaEm?: string | null;
    moeda?: Moeda; debito?: boolean; valorParcela?: number; valorTotal?: number; efeito?: Efeito; divisao?: Divisao | null;
    automatico?: boolean; editado?: boolean; ignorados?: string[]; ocorrencia?: string; valorInvalido?: boolean;
    debitado?: { contaId: Id; valor: number };          // formato anterior (2.8–3.1)
    /** Formato anterior do "Pagar fatura" (débito na conta + receita no cartão): convertido para o tipo "fatura" ao abrir */
    pagamentoCartao?: boolean;
    /** Identificador da transação no extrato do banco (FITID do OFX): reimportar o mesmo extrato não duplica */
    origemId?: string;
    /** Pagamento de fatura (tipo "fatura"): as duas transações têm o mesmo grupo; "pagante" aparece em Transações, "cartao" não */
    pagamento?: { grupo: Id; lado: "pagante" | "cartao" };
    /** Transferência entre contas cadastradas (tipo "interno"): a saída e a entrada têm o mesmo grupo; dividida, cada
     *  parte de um lado tem a gêmea do outro com o mesmo número de parte */
    transferencia?: { grupo: Id; lado: Sentido; parte: number };
    /** Receita que quita a fatura de um perfil: o mês ("AAAA-MM") da fatura paga (o perfil é o do lançamento) */
    faturaPerfil?: string;
  }
  /** Ajuste da fatura de um perfil (contribuição, desconto ou arredondamento) */
  interface AjusteFatura { descricao: string; valor: number }
  /** Ajustes guardados de uma fatura (chave "perfilId|AAAA-MM") */
  interface FaturaGuardada { contribuicoes: AjusteFatura[]; descontos: AjusteFatura[]; arredondamentos: AjusteFatura[] }
  interface GrupoOrcamento { naoAtribuido: number; orcamentos: Record<string, number> }
  interface ChavePix { chave: string; nome: string; cidade: string }
  interface ConfigDoc {
    foto?: string; orcamentoAtivo?: boolean; pix?: ChavePix;
    multicambio?: boolean; moeda?: Moeda; moedasIniciadas?: Moeda[];
  }
  interface Documento {
    versao: number; perfis: Perfil[]; contas: Conta[]; categorias: Categoria[]; lancamentos: Lancamento[];
    grupos: Record<string, GrupoOrcamento>; config: ConfigDoc; meta: { ultimaGravacao?: string; saldoPorTransacao?: number };
    faturas: Record<string, FaturaGuardada>;
  }

  /* ---------------- o que as telas recebem ---------------- */
  type ResumoCategoria = { nome: string; icone: string; cor: string | null };
  /** Lançamento como a interface o recebe: com nome da conta, categoria e perfil */
  /** parFatura: no pagamento de fatura, o id da outra transação do par (a do cartão abre a do pagante).
   *  parTransferencia: na transferência entre contas, a outra transação. contaPar: a conta da outra transação do par
   *  (transferência ou pagamento de fatura) */
  type LancamentoTela = Lancamento & { nomeConta: string; ultimos4Digitos: string; categoria: ResumoCategoria | null; perfil: { nome: string; cor: string | null } | null;
    parFatura?: Id | null; parTransferencia?: Id | null; contaPar?: Id | null };
  interface ContaTela {
    id: Id; nome: string; ultimos4Digitos: string; tipo: string; tipoInvestimento: string; oculta: boolean; cor: string | null | undefined;
    instituicao: string; limite: number | null; fechamento: number | null; vencimento: number | null; ciclos: Record<string, CicloCartao>;
    cicloAtual: { fechamento: number | null; vencimento: number | null; soEsteMes: boolean } | null;
    emprestimo: ContratoEmprestimo | null; valor: number; variacaoPercentual: number;
  }
  type CategoriaTela = Categoria & { usada: boolean; gasto: number; reservado: number; reservadoFixo: number; orcamentoPorMes: boolean; coberturaGrupo?: number };
  interface GrupoTela { nome: string; naoAtribuido: number; naoAtribuidoBase: number; naoAtribuidoFixo: number; porMes: boolean; coberto: number; subcategorias: number; total: number }
  /** Categorias na ordem da lista (categoriasShared.estruturar): soltas ou grupos com os totais */
  interface BlocoGrupoCategorias { tipo: "grupo"; nome: string; itens: CategoriaTela[]; gasto: number; naoAtribuido: number; reservado: number; quantidade: number }
  type BlocoCategorias = BlocoGrupoCategorias | { tipo: "categoria"; cat: CategoriaTela };
  type PerfilTela = Perfil & { orcamento: number; arquivado: boolean; gasto: number; quantidade: number };
  /** Ocorrência de uma recorrência num mês (lista de Recorrências) */
  interface ItemRecorrencia {
    id: string; serieId: Id; mes: string; chave: string; data: string; descricao: string; tipoRecorrencia: string;
    recorrencia?: string | null; parcela: number | null | undefined; parcelaTotal?: number | null; categoriaId?: Id | null;
    categoria: ResumoCategoria | null; valor: number; pago: boolean; lancamentoId: Id | null; encerrada: boolean; proxima?: boolean;
  }
  interface ValorVariacao { valor: number; variacaoPercentual: number }

  interface RespostaLancamentos { lancamentos: LancamentoTela[] }
  /**
   * Painel da conta. Cartão: a fatura ABERTA (mes = mês do fechamento; de inicio até o dia antes de fechamento),
   * com a fatura anterior (dívida de antes do ciclo), cada lançamento com o valor na fatura (compra negativa,
   * pagamento/estorno positivo) e o total (dívida de agora): anterior + lançamentos = total. Outras contas: o mês atual.
   */
  type ExtratoConta =
    | { tipo: "mes"; mes: string; lancamentos: LancamentoTela[] }
    | { tipo: "fatura"; mes: string; inicio: string | null; fechamento: string | null; anterior: number; total: number;
        lancamentos: Array<LancamentoTela & { naFatura: number }> };
  interface RespostaContas {
    contas: ContaTela[];
    resumo: { ativos: ValorVariacao; passivos: ValorVariacao; serie: Array<{ data: string; ativos: number; passivos: number }> };
  }
  interface AlocacaoInvestimento { tipoInvestimento: string; icone: string; percentual: number }
  interface RespostaInvestimentos {
    contas: ContaTela[]; incluidas: Id[]; alocacoes: AlocacaoInvestimento[];
    resumo: ValorVariacao & { serie: Array<{ data: string; valor: number }> };
  }
  interface RespostaCategorias { mes: string; resumo: { gasto: number; reservado: number }; categorias: CategoriaTela[]; grupos: Record<string, GrupoTela> }
  interface RespostaRecorrencias {
    mes: string; resumo: { restante: number; pago: number };
    recorrencias: ItemRecorrencia[]; proximas: ItemRecorrencia[]; arquivadas: ItemRecorrencia[];
  }
  interface RespostaPerfis { mes: string; perfis: PerfilTela[]; resumo: { gasto: number; lancamentosMes: number } }
  interface RespostaConfig {
    foto: string | null; ultimaGravacao: string | null; orcamentoAtivo: boolean; pix: ChavePix | null;
    multicambio: boolean; moeda: Moeda; moedasIniciadas: Moeda[];
  }
  interface RespostaDashboard {
    gastoMensal: { mes: string; dias: Array<{ data: string; valor: number }>; total: number; orcamento: number; ultimoDia: number };
    contas: RespostaContas; categorias: RespostaCategorias; recorrencias: RespostaRecorrencias; ultimosLancamentos: LancamentoTela[];
  }
  /**
   * todos: perfil "Todos"; cartaoId: a conta escolhida (null = todas); consulta: sem ajustes, recebidos, saldo anterior e Pix;
   * incluirAberto: faturas de cartão em aberto entraram (até hoje); dia11: a conta usa a regra "até o dia 11 do mês seguinte".
   * periodos: uma linha por faixa de cada conta (aberta: o fechamento ainda não passou).
   */
  interface RespostaFatura {
    perfil: Perfil | null; todos: boolean; cartaoId: Id | null; consulta: boolean; mes: string; moeda: Moeda;
    incluirAberto: boolean; hoje: string; dia11: boolean;
    lancamentos: LancamentoTela[];
    ajustes: FaturaGuardada;
    periodos: Array<{ contaId: Id; nome: string; ultimos4Digitos: string; inicio: string; fim: string; semFechamento: boolean; aberta: boolean; emprestimo: boolean }>;
    recebimentos: LancamentoTela[]; saldoAnterior: number; pix: ChavePix | null;
  }

  /** Leituras do serviço → resposta (o serviço é conferido contra esta tabela) */
  interface RespostasLeitura {
    /** lixeira temporal do Zo: cópias do documento antes e depois de cada gravação (só na memória da aba) */
    abrirMarco: { marco: string };
    fecharMarco: { fechado: boolean };
    descartarMarcos: { descartados: boolean };
    getLancamentos: RespostaLancamentos;
    getLancamentosOutrasMoedas: { moeda: Moeda; lancamentos: Array<{ id: Id; data: string; descricao: string; valor: number; moeda: Moeda; tipo: string; recorrencia: string | null }> };
    getContas: RespostaContas;
    getInvestimentos: RespostaInvestimentos;
    getCategorias: RespostaCategorias;
    getRecorrencias: RespostaRecorrencias;
    getPerfis: RespostaPerfis;
    getConfig: RespostaConfig;
    getContaHistorico: { conta: ContaTela; diferenca: number; serie: Array<{ data: string; valor: number }> };
    getExtratoConta: ExtratoConta;
    /** faturas fechadas com valor a pagar (mes null = saldo de antes dos ciclos conhecidos); aberta = ciclo atual até hoje */
    getImpactoExclusao: { marca: string };
    getFaturasAPagar: { total: number; aberta: number; fechadas: number;
      faturas: Array<{ mes: string | null; inicio: string | null; fechamento: string | null; vencimento: string | null; total: number; aPagar: number }> };
    getCategoriaSerie: { meses: Array<{ mes: string; gasto: number }>; reservado: number };
    sugerirCategorias: { sugestoes: Array<{ categoriaId: Id | null; nome: string | null; alternativas: Array<{ categoriaId: Id; nome: string; pontos: number }> }> };
    getSerieRecorrencia: { pontos: Array<{ mes: string; data: string; valor: number; pago: boolean; futuro: boolean }>; lancamentos: LancamentoTela[] };
    getDashboard: RespostaDashboard;
    getBoletoData: RespostaFatura;
  }
  type NomeLeitura = keyof RespostasLeitura;

  /** Todas as ações da ponte (js/bridge/messages.ts: ACTIONS[nome] === nome) */
  type NomeAcao = NomeLeitura
    | "getSession" | "registerUser" | "reenviarConfirmacao" | "conferirLink" | "pedirRecuperacao" | "abrirRecuperacao" | "concluirRecuperacao"
    | "getProtecao" | "setProtecao" | "repararRecuperacao" | "zoConsentimento" | "zoConversar" | "login" | "verificar2FA" | "logout" | "getArmazenamento" | "getGoogle" | "verificarAtualizacao"
    | "createLancamento" | "updateLancamento" | "deleteLancamento" | "updateUser" | "changePassword" | "wipeUserData" | "deleteUser"
    | "iniciar2FA" | "confirmar2FA" | "desativar2FA" | "statusCodigosBackup" | "gerarCodigosBackup" | "biometriaDisponivel" | "listarBiometrias" | "registrarBiometria" | "removerBiometria" | "confirmarBiometria" | "loadUserData" | "saveUserData"
    | "createConta" | "updateConta" | "updateCicloCartao" | "deleteConta"
    | "createCategoria" | "updateCategoria" | "deleteCategoria" | "createCategoriasSugeridas"
    | "createPerfil" | "updatePerfil" | "deletePerfil" | "arquivarPerfil"
    | "updateLancamentosEmLote" | "deleteLancamentos" | "updateConfig"
    | "pagarRecorrencia" | "encerrarRecorrencia" | "excluirRecorrencia" | "tornarRecorrente" | "vincularRecorrencia" | "desvincularRecorrencia"
    | "dividirLancamento" | "pagarFatura" | "salvarFatura" | "receberFatura" | "importarLancamentos"
    | "updateGrupo" | "desagruparCategorias" | "transferirMoeda" | "desfazerMarco";
  /* ---------------- sessão e conta (host-web.ts, conferido contra esta tabela) ---------------- */
  /* ---------------- Zo, o assistente ---------------- */
  /** Chamada de ferramenta escolhida pelo Zo (argumentos em JSON, conferidos no navegador antes de usar) */
  /** problemas: argumentos fora do esquema (o servidor marca; o navegador não executa e devolve ao modelo) */
  interface ChamadaZo { id: string; nome: string; argumentos: string; problemas?: string[] }
  interface RespostaZo { texto: string | null; chamadas: ChamadaZo[] }
  /** Uma mensagem da conversa como a API recebe (sem papel de sistema: as instruções ficam no servidor) */
  type MensagemZo = { papel: "usuario"; texto: string } | { papel: "assistente"; texto: string | null; chamadas: ChamadaZo[] }
    | { papel: "ferramenta"; id: string; resultado: string };
  /** Por que a recuperação não traz os dados: escolha da pessoa, cópia ainda não guardada, cópia que não abre, dados ilegíveis */
  type MotivoRecuperacao = "avancada" | "sem_copia" | "copia_invalida" | "dados_ilegiveis";
  /** Sessão como a interface a recebe; doisFatores sem authenticated = falta o código do 2FA */
  /** Biometria ou chave de acesso cadastrada (só o nome e as datas; a chave pública fica no servidor) */
  interface BiometriaTela { id: string; nome: string; prf: boolean; criadoEm: string | null; usadoEm: string | null }
  interface RespostaSessao { authenticated: boolean; user?: UsuarioSessao | null; email?: string; doisFatores?: boolean }
  interface RespostasHost {
    getArmazenamento: { available: boolean; turnstile?: string | null; google?: boolean; desafio?: boolean };
    getGoogle: { email: string; nome?: string; contaExiste: boolean } | null;
    getSession: RespostaSessao;
    login: RespostaSessao;
    verificar2FA: RespostaSessao;
    logout: RespostaSessao;
    /** e-mail ligado no servidor: falta confirmar pelo link (confirmarEmail) */
    registerUser: RespostaSessao & { confirmarEmail?: boolean };
    reenviarConfirmacao: { enviado: boolean };
    conferirLink: { email: string; ativa: boolean };
    pedirRecuperacao: { enviado: boolean };
    /**
     * manter: os dados abrem com a cópia da chave (false = a conta só recomeça vazia, depois de confirmar; motivo diz por quê).
     * restaurada: o documento atual não abria e voltou a cópia mais recente do histórico. descartadas: cópias que não abriram.
     */
    abrirRecuperacao: { email: string; manter: boolean; motivo: MotivoRecuperacao | null;
      restaurada: { versao: number; quando: string | null } | null; descartadas: number };
    concluirRecuperacao: { email: string; recomecou: boolean };
    getProtecao: { avancada: boolean; recuperacao: boolean };
    setProtecao: { avancada: boolean; recuperacao: boolean };
    repararRecuperacao: { avancada: boolean; recuperacao: boolean };
    zoConsentimento: { aceito: boolean };
    zoConversar: RespostaZo;
    verificarAtualizacao: { mudou: boolean; versao?: number };
    /** documento decifrado (o serviço confere tudo em normalizar); aviso: restaurado da cópia, documento sumido… */
    loadUserData: { documento: unknown; aviso: string | null; somenteLeitura?: boolean };
    saveUserData: { salvo: boolean };
    /** recuperacaoPendente: a senha mudou, mas a cópia nova da chave não foi guardada (Configurações › Segurança repara) */
    /** descartadas: cópias antigas do histórico que já não abriam e saíram com a troca (a tela avisa quantas) */
    changePassword: { alterada: boolean; recuperacaoPendente?: boolean; descartadas?: number };
    updateUser: RespostaSessao;
    wipeUserData: { apagado: boolean };
    deleteUser: { excluido: boolean };
    iniciar2FA: { chave: string; uri: string };
    /** codigosBackup: os dez códigos de uso único, mostrados só nesta resposta */
    confirmar2FA: RespostaSessao & { codigosBackup?: string[] };
    desativar2FA: RespostaSessao;
    statusCodigosBackup: { restantes: number };
    gerarCodigosBackup: { codigosBackup: string[] };
    /** plataforma: o próprio aparelho tem biometria ou PIN (Windows Hello, Touch ID, desbloqueio do celular) */
    biometriaDisponivel: { disponivel: boolean; plataforma: boolean };
    listarBiometrias: { chaves: BiometriaTela[] };
    registrarBiometria: { nome: string };
    removerBiometria: { removida: boolean };
    confirmarBiometria: { confirmado: boolean };
  }
  /** Gravações do serviço → resposta (o serviço é conferido contra esta tabela) */
  interface RespostasEscrita {
    /** desfeitas: o que voltou; conflitos: o que foi mexido depois e ficou como está */
    desfazerMarco: { desfeitas: number; conflitos: number };
    createLancamento: { lancamento: LancamentoTela };
    updateLancamento: { lancamento: LancamentoTela };
    deleteLancamento: { id: Id };
    updateLancamentosEmLote: { alterados: number };
    deleteLancamentos: { excluidos: number };
    pagarRecorrencia: { lancamentoId: Id | null };
    tornarRecorrente: { serieId: Id };
    vincularRecorrencia: { serieId: Id };
    desvincularRecorrencia: { id: Id };
    excluirRecorrencia: { serieId: Id };
    encerrarRecorrencia: { serieId: Id };
    dividirLancamento: { id: Id; grupo: string };
    salvarFatura: { ok: boolean };
    receberFatura: { lancamento: LancamentoTela };
    pagarFatura: { pagamento: LancamentoTela; cartao: LancamentoTela };
    importarLancamentos: { importados: number; repetidos: number };
    createConta: { conta: ContaTela };
    updateCicloCartao: { conta: ContaTela };
    updateConta: { conta: ContaTela; id: Id; cor: string | null | undefined };
    deleteConta: { id: Id };
    createCategoria: { categoria: Categoria };
    updateCategoria: { categoria: Categoria; id: Id; cor: string | null };
    deleteCategoria: { id: Id };
    createCategoriasSugeridas: { total: number };
    updateGrupo: { coberto: number; restante: number };
    desagruparCategorias: { desagrupadas: number };
    createPerfil: { perfil: Perfil };
    updatePerfil: { perfil: Perfil; id: Id; cor: string | null };
    deletePerfil: { id: Id };
    arquivarPerfil: { id: Id; arquivado: boolean };
    updateConfig: { foto: string | null; orcamentoAtivo: boolean; pix: ChavePix | null; multicambio: boolean; moeda: Moeda; primeiraVez: boolean };
    transferirMoeda: { transferidos: number };
  }
  type NomeEscrita = keyof RespostasEscrita;
  /** Resposta de qualquer ação: leitura ou gravação do serviço, ou ação do host (sessão e conta) */
  type RespostaDe<K extends NomeAcao> = K extends NomeLeitura ? RespostasLeitura[K] : K extends NomeEscrita ? RespostasEscrita[K]
    : K extends keyof RespostasHost ? RespostasHost[K] : never;

  /** Dados guardados no estado (store.data[chave]) e a leitura que preenche cada chave */
  interface DadosEstado {
    lancamentos: RespostaLancamentos;
    contas: RespostaContas;
    investimentos: RespostaInvestimentos;
    categorias: RespostaCategorias;
    recorrencias: RespostaRecorrencias;
    perfis: RespostaPerfis;
    config: RespostaConfig;
    dashboard: RespostaDashboard;
  }
  type ChaveDados = keyof DadosEstado;
  /** store.data: cada chave começa vazia (null) e é preenchida pela leitura dela */
  type DadosNoEstado = { [K in ChaveDados]?: DadosEstado[K] | null };
  interface LeituraDaChave {
    lancamentos: "getLancamentos"; contas: "getContas"; investimentos: "getInvestimentos"; categorias: "getCategorias";
    recorrencias: "getRecorrencias"; perfis: "getPerfis"; config: "getConfig"; dashboard: "getDashboard";
  }
}
