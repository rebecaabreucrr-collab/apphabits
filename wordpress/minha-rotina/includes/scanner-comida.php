<?php
/**
 * Scanner de prato: a foto vai para o Google Gemini (chave gratuita do Google AI Studio),
 * que devolve os alimentos com gramas, calorias, carboidratos, proteínas e gorduras estimados.
 * A chave fica só no WordPress; o celular nunca a recebe.
 */
defined( 'ABSPATH' ) || exit;

define( 'MR_OPT_GEMINI', 'minha_rotina_gemini_key' );
defined( 'MR_GEMINI_MODEL' ) || define( 'MR_GEMINI_MODEL', 'gemini-2.5-flash' );
defined( 'MR_GEMINI_URL' ) || define( 'MR_GEMINI_URL', 'https://generativelanguage.googleapis.com/v1beta/models/' );

add_action( 'rest_api_init', function () {
	register_rest_route( 'minha-rotina/v1', '/comida', array(
		array( 'methods' => 'GET', 'callback' => function () { return new WP_REST_Response( array( 'ready' => (bool) get_option( MR_OPT_GEMINI ) ), 200 ); }, 'permission_callback' => 'mr_can_access' ),
		array( 'methods' => 'POST', 'callback' => 'mr_food_scan', 'permission_callback' => 'mr_can_access' ),
	) );
} );

function mr_food_scan( WP_REST_Request $req ) {
	$key = get_option( MR_OPT_GEMINI );
	if ( ! $key ) {
		return new WP_REST_Response( array( 'message' => 'Falta colar a chave do Google Gemini no painel do WordPress (Minha Rotina → Scanner de prato).' ), 400 );
	}
	$img = (string) ( $req->get_json_params()['image'] ?? '' );
	if ( ! preg_match( '#^data:image/jpeg;base64,([A-Za-z0-9+/=]+)$#', $img, $m ) || strlen( $m[1] ) > 6 * 1024 * 1024 ) {
		return new WP_REST_Response( array( 'message' => 'Foto inválida ou grande demais.' ), 400 );
	}
	// limite diário por pessoa (protege a cota gratuita)
	$uid = get_current_user_id();
	$day = 'mr_food_n_' . $uid . '_' . gmdate( 'Ymd' );
	$n   = (int) get_transient( $day );
	if ( $n >= 60 ) {
		return new WP_REST_Response( array( 'message' => 'Limite de 60 fotos por dia atingido. Amanhã libera de novo.' ), 429 );
	}
	set_transient( $day, $n + 1, DAY_IN_SECONDS );

	$prompt = 'tabela' === ( $req->get_json_params()['mode'] ?? '' )
		// foto da tabela nutricional da embalagem: um item, com os valores da PORÇÃO como estão impressos
		? 'Leia a tabela de informação nutricional desta foto de embalagem. Devolva UM item: em "nome" o nome do produto se aparecer (senão "Produto"), '
			. 'em "gramas" o tamanho da porção em g ou ml, e em kcal, carboidratos, proteinas e gorduras (gorduras totais) os valores DESSA porção, exatamente como impressos. '
			. 'Se a tabela só tiver a coluna de 100 g, use gramas = 100 e os valores de 100 g. Se não houver tabela nutricional legível, devolva a lista vazia e explique em "aviso".'
		: 'Você é nutricionista. Identifique cada alimento e bebida visível nesta foto de refeição (comida brasileira é comum). '
		. 'Para cada um, estime a quantidade em gramas (ou ml) pelo tamanho no prato e as calorias, carboidratos, proteínas e gorduras DESSA quantidade, '
		. 'usando valores típicos da tabela TACO. Nomes em português do Brasil, curtos. Se a foto não mostrar comida, devolva a lista vazia e explique em "aviso".';
	$schema = array(
		'type'       => 'OBJECT',
		'properties' => array(
			'itens' => array( 'type' => 'ARRAY', 'items' => array(
				'type'       => 'OBJECT',
				'properties' => array(
					'nome' => array( 'type' => 'STRING' ), 'gramas' => array( 'type' => 'NUMBER' ), 'kcal' => array( 'type' => 'NUMBER' ),
					'carboidratos' => array( 'type' => 'NUMBER' ), 'proteinas' => array( 'type' => 'NUMBER' ), 'gorduras' => array( 'type' => 'NUMBER' ),
				),
				'required'   => array( 'nome', 'gramas', 'kcal', 'carboidratos', 'proteinas', 'gorduras' ),
			) ),
			'aviso' => array( 'type' => 'STRING' ),
		),
		'required'   => array( 'itens' ),
	);
	$res  = wp_remote_post( MR_GEMINI_URL . MR_GEMINI_MODEL . ':generateContent', array(
		'timeout' => 45,
		'headers' => array( 'Content-Type' => 'application/json', 'x-goog-api-key' => $key ),
		'body'    => wp_json_encode( array(
			'contents'         => array( array( 'parts' => array(
				array( 'inline_data' => array( 'mime_type' => 'image/jpeg', 'data' => $m[1] ) ),
				array( 'text' => $prompt ),
			) ) ),
			'generationConfig' => array( 'responseMimeType' => 'application/json', 'responseSchema' => $schema, 'temperature' => 0.2 ),
		) ),
	) );
	if ( is_wp_error( $res ) ) {
		return new WP_REST_Response( array( 'message' => 'Sem resposta do Google. Tente de novo.' ), 502 );
	}
	$code = (int) wp_remote_retrieve_response_code( $res );
	$body = json_decode( wp_remote_retrieve_body( $res ), true );
	if ( 200 !== $code ) {
		$msg = 429 === $code ? 'O Google pediu uma pausa (limite do plano gratuito). Tente daqui a pouco.'
			: ( in_array( $code, array( 400, 401, 403 ), true ) ? 'O Google recusou a chave. Confira a chave no painel do WordPress.' : 'O Google não conseguiu analisar a foto agora.' );
		return new WP_REST_Response( array( 'message' => $msg ), 502 );
	}
	$out = json_decode( (string) ( $body['candidates'][0]['content']['parts'][0]['text'] ?? '' ), true );
	$num = function ( $v, $max ) { return max( 0, min( $max, round( (float) $v, 1 ) ) ); };
	$items = array();
	foreach ( (array) ( $out['itens'] ?? array() ) as $it ) {
		$name = sanitize_text_field( (string) ( $it['nome'] ?? '' ) );
		if ( '' === $name ) {
			continue;
		}
		$items[] = array( 'name' => mb_substr( $name, 0, 60 ), 'g' => $num( $it['gramas'] ?? 0, 3000 ), 'kcal' => $num( $it['kcal'] ?? 0, 5000 ),
			'c' => $num( $it['carboidratos'] ?? 0, 1000 ), 'p' => $num( $it['proteinas'] ?? 0, 1000 ), 'f' => $num( $it['gorduras'] ?? 0, 1000 ) );
	}
	return new WP_REST_Response( array( 'items' => array_slice( $items, 0, 20 ), 'note' => sanitize_text_field( (string) ( $out['aviso'] ?? '' ) ) ), 200 );
}

/* ---------- painel: chave do Gemini ---------- */
add_action( 'admin_post_mr_gemini', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( 'Sem permissão', 403 );
	}
	check_admin_referer( 'mr_gemini' );
	$k = isset( $_POST['gemini_key'] ) ? sanitize_text_field( wp_unslash( $_POST['gemini_key'] ) ) : '';
	if ( ! empty( $_POST['remover'] ) ) {
		delete_option( MR_OPT_GEMINI );
	} elseif ( '' !== $k ) {
		update_option( MR_OPT_GEMINI, $k, false );
	}
	wp_safe_redirect( admin_url( 'admin.php?page=minha-rotina&mr_msg=saved#scanner' ) );
	exit;
} );
function mr_food_admin_section() {
	$has = (bool) get_option( MR_OPT_GEMINI );
	?>
	<h2 id="scanner">🍽️ Scanner de prato (Dieta)</h2>
	<p>Para o app reconhecer a comida pela foto do prato, use uma chave gratuita do Google Gemini (não precisa de cartão):</p>
	<ol>
		<li>Entre em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> com a sua conta Google.</li>
		<li>Clique em <b>Criar chave de API</b> (Create API key) e copie a chave.</li>
		<li>Cole abaixo e salve.</li>
	</ol>
	<p class="description">No plano gratuito o Google tem limite de fotos por dia e pode usar as fotos enviadas para melhorar os serviços dele. Só a foto do prato é enviada.</p>
	<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
		<?php wp_nonce_field( 'mr_gemini' ); ?>
		<input type="hidden" name="action" value="mr_gemini">
		<p><input type="password" class="regular-text" name="gemini_key" value="" placeholder="<?php echo $has ? '•••••••• (já salva — deixe em branco para manter)' : 'Cole a chave aqui'; ?>" autocomplete="new-password">
			<button class="button button-primary">Salvar</button>
			<?php if ( $has ) : ?><button class="button button-link-delete" name="remover" value="1">Remover chave</button> <span style="color:#15803d">✓ configurado</span><?php endif; ?></p>
	</form>
	<?php
}
